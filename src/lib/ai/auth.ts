/**
 * Nostr authentication for the Bitdigo Commercial Gateway.
 *
 * Flow:
 *   POST /v1/auth/challenge { appId } → sign kind:22242 (challenge + domain tags)
 *   → POST /v1/auth/verify { event, appId } → { tokens, auth }.
 *
 * The gateway wraps successful responses in `{ status: "success", data: ... }`;
 * this client also accepts the legacy flat response shape so older hosts keep
 * working during the `ai.bitdigo.com` migration. The app id is bound into the
 * JWT, so it must be sent at verify time. The access token (15 min) stays in
 * memory; only the refresh token is persisted, and only on this device.
 */
import { browser } from '$app/environment';
import { activeSigner, type NostrSigner, type UnsignedEvent } from '$lib/auth/signer';
import { AiError } from './transport/types';

const STORAGE_KEY = 'bitos:ai:auth';
const EXPIRY_SKEW_MS = 30_000;
const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
const DEFAULT_SIGN_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
	if (!Number.isFinite(ms) || ms <= 0) return promise;
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new AiError('timeout', message, 408));
		}, ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			}
		);
	});
}

export interface BdgoTokens {
	accessToken: string;
	refreshToken: string;
	accessExpiresIn: number;
	refreshExpiresIn: number;
}

export interface BdgoLoginResult {
	tokens: BdgoTokens;
	user: {
		pubkey: string;
		npub?: string;
		preferredLang?: string;
		balanceUnits?: string;
		appId?: string;
		workspaceId?: string;
	};
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface BdgoAuthOptions {
	baseUrl: string;
	appId: string;
	/** NIP-42 `domain` tag value; defaults to the URL hostname (no port). */
	domain?: string;
	/** Optional workspace id sent to challenge/verify and scoped requests. */
	workspaceId?: string;
	/** Required on `/v1/auth/verify` when the gateway enforces app keys. */
	appKey?: string;
	/** Injected in tests; defaults to the app's active account signer. */
	signer?: () => NostrSigner;
	fetchImpl?: Fetcher;
	storage?: KeyValueStore | null;
	now?: () => number;
}

function browserStorage(): KeyValueStore | null {
	if (!browser) return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Unwrap the gateway `{ status: "success", data: ... }` envelope when present. */
export function unwrapGatewayEnvelope<T = unknown>(payload: unknown): T {
	if (isRecord(payload) && payload.status === 'success' && 'data' in payload) {
		return payload.data as T;
	}
	return payload as T;
}

function readTokens(input: unknown): BdgoTokens | null {
	if (!isRecord(input)) return null;
	const accessToken = input.accessToken;
	const refreshToken = input.refreshToken;
	if (typeof accessToken !== 'string' || !accessToken) return null;
	if (typeof refreshToken !== 'string' || !refreshToken) return null;
	const accessExpiresIn = Number(input.accessExpiresIn);
	const refreshExpiresIn = Number(input.refreshExpiresIn);
	return {
		accessToken,
		refreshToken,
		accessExpiresIn:
			Number.isFinite(accessExpiresIn) && accessExpiresIn > 0 ? accessExpiresIn : 900,
		refreshExpiresIn:
			Number.isFinite(refreshExpiresIn) && refreshExpiresIn > 0 ? refreshExpiresIn : 2_592_000
	};
}

function extractTokens(payload: unknown): BdgoTokens | null {
	const unwrapped = unwrapGatewayEnvelope<unknown>(payload);
	if (isRecord(unwrapped) && 'tokens' in unwrapped) {
		return readTokens(unwrapped.tokens);
	}
	return readTokens(unwrapped);
}

function extractChallenge(payload: unknown): string | null {
	const unwrapped = unwrapGatewayEnvelope<unknown>(payload);
	if (isRecord(unwrapped) && typeof unwrapped.challenge === 'string' && unwrapped.challenge) {
		return unwrapped.challenge;
	}
	return null;
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
	try {
		const body = (await response.json()) as { error?: { message?: string; code?: string } };
		if (body.error?.message) return body.error.message;
		if (body.error?.code) return body.error.code;
	} catch {
		/* non-JSON error body — use the fallback */
	}
	return fallback;
}

export class BdgoAuth {
	private readonly baseUrl: string;
	private readonly appId: string;
	private readonly authDomain: string | null;
	private readonly workspaceId: string | null;
	private readonly appKey: string | null;
	private readonly fetchImpl: Fetcher;
	private readonly storage: KeyValueStore | null;
	private readonly now: () => number;
	private readonly signerFactory: () => NostrSigner;

	private accessToken: string | null = null;
	private expiresAt = 0;
	private refreshToken: string | null = null;
	private pending: Promise<string> | null = null;

	constructor(options: BdgoAuthOptions) {
		this.baseUrl = options.baseUrl.replace(/\/+$/, '');
		this.appId = options.appId;
		this.authDomain = options.domain?.trim() || null;
		this.workspaceId = options.workspaceId?.trim() || null;
		this.appKey = options.appKey?.trim() || null;
		this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
		this.storage = options.storage === undefined ? browserStorage() : options.storage;
		this.now = options.now ?? (() => Date.now());
		this.signerFactory = options.signer ?? (() => activeSigner());
		this.restore();
	}

	/** The host the challenge event must name in its `domain` tag. */
	get domain(): string {
		if (this.authDomain) return this.authDomain;
		try {
			return new URL(this.baseUrl).hostname || 'localhost';
		} catch {
			return 'localhost';
		}
	}

	/** True when a refresh token is available (UI hint, not an auth check). */
	get hasSession(): boolean {
		return this.refreshToken !== null;
	}

	/** A usable access token, refreshing or re-authenticating as needed. */
	async token(forceRefresh = false): Promise<string> {
		if (!forceRefresh && this.accessToken && this.now() < this.expiresAt - EXPIRY_SKEW_MS) {
			return this.accessToken;
		}
		this.pending ??= this.obtain().finally(() => {
			this.pending = null;
		});
		return this.pending;
	}

	/** Drop cached tokens (sign-out, provider switch, revoke). */
	clear(): void {
		this.accessToken = null;
		this.expiresAt = 0;
		this.refreshToken = null;
		this.pending = null;
		this.storage?.removeItem(STORAGE_KEY);
	}

	/**
	 * Revoke this device's refresh session server-side, then clear locally.
	 * Safe to call when already signed out; network failures are ignored.
	 */
	async logout(): Promise<void> {
		const refreshToken = this.refreshToken;
		if (refreshToken) {
			try {
				await this.fetchImpl(`${this.baseUrl}/v1/auth/logout`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
					body: JSON.stringify({ refreshToken })
				});
			} catch {
				/* best effort: local clear still signs this device out */
			}
		}
		this.clear();
	}

	/**
	 * Revoke every refresh session for this account. Refreshes once to obtain a
	 * valid Bearer token; if that fails, falls back to revoking this session.
	 */
	async logoutAll(): Promise<void> {
		const refreshToken = this.refreshToken;
		let accessToken = this.accessToken;
		if (refreshToken) {
			try {
				accessToken = await this.refresh(refreshToken);
			} catch {
				/* keep the existing access token if still present */
			}
		}

		if (accessToken) {
			try {
				await this.fetchImpl(`${this.baseUrl}/v1/auth/logout-all`, {
					method: 'POST',
					headers: {
						Accept: 'application/json',
						Authorization: `Bearer ${accessToken}`
					}
				});
				this.clear();
				return;
			} catch {
				/* fall back to revoking this session only */
			}
		}
		if (refreshToken) {
			await this.logout();
			return;
		}
		this.clear();
	}

	/** Prefer rotating the refresh token; only sign again when it is unusable. */
	private async obtain(): Promise<string> {
		if (this.refreshToken) {
			try {
				return await this.refresh(this.refreshToken);
			} catch {
				// Expired/rotated refresh token — fall through to a fresh login.
				this.clear();
			}
		}
		return this.login();
	}

	private async login(): Promise<string> {
		const challengeResponse = await withTimeout(
			this.fetchImpl(`${this.baseUrl}/v1/auth/challenge`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
				body: JSON.stringify({
					appId: this.appId,
					...(this.workspaceId ? { workspaceId: this.workspaceId } : {})
				})
			}),
			DEFAULT_FETCH_TIMEOUT_MS,
			'AI sign-in challenge timed out. Please try again.'
		);
		if (!challengeResponse.ok) {
			throw new AiError(
				'auth_error',
				await readErrorMessage(challengeResponse, 'Could not start the AI sign-in challenge'),
				challengeResponse.status
			);
		}
		const challenge = extractChallenge(await challengeResponse.json());
		if (!challenge) {
			throw new AiError('auth_error', 'AI sign-in challenge was empty', 502);
		}

		const signer = this.signerFactory();
		if (!(await signer.isAvailable())) {
			throw new AiError(
				'auth_error',
				'Sign in with your Nostr account to use the built-in AI',
				401
			);
		}

		const unsigned: UnsignedEvent = {
			kind: 22242,
			created_at: Math.floor(this.now() / 1000),
			tags: [
				['challenge', challenge],
				['domain', this.domain]
			],
			content: 'Sign in to Bitdigo AI'
		};
		const event = await withTimeout(
			signer.sign(unsigned),
			DEFAULT_SIGN_TIMEOUT_MS,
			'Nostr signer did not respond in time. Approve the signing prompt and try again.'
		);

		const verifyResponse = await withTimeout(
			this.fetchImpl(`${this.baseUrl}/v1/auth/verify`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					'X-App-Id': this.appId,
					...(this.appKey ? { 'X-App-Key': this.appKey } : {})
				},
				body: JSON.stringify({
					event,
					challenge,
					domain: this.domain,
					appId: this.appId,
					...(this.workspaceId ? { workspaceId: this.workspaceId } : {})
				})
			}),
			DEFAULT_FETCH_TIMEOUT_MS,
			'AI sign-in verification timed out. Please try again.'
		);
		if (!verifyResponse.ok) {
			throw new AiError(
				'auth_error',
				await readErrorMessage(verifyResponse, 'AI sign-in was rejected'),
				verifyResponse.status
			);
		}
		const verified = readLoginResult(await verifyResponse.json());
		if (!verified) {
			throw new AiError('auth_error', 'AI sign-in returned no tokens', 502);
		}
		this.applyTokens(verified.tokens);
		return verified.tokens.accessToken;
	}

	private async refresh(refreshToken: string): Promise<string> {
		const response = await withTimeout(
			this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
				body: JSON.stringify({ refreshToken })
			}),
			DEFAULT_FETCH_TIMEOUT_MS,
			'AI session refresh timed out. Please try again.'
		);
		if (!response.ok) {
			throw new AiError(
				'auth_error',
				await readErrorMessage(response, 'AI session expired'),
				response.status
			);
		}
		const tokens = extractTokens(await response.json());
		if (!tokens) {
			throw new AiError('auth_error', 'AI session refresh returned no token', 502);
		}
		this.applyTokens(tokens);
		return tokens.accessToken;
	}

	private applyTokens(tokens: BdgoTokens): void {
		this.accessToken = tokens.accessToken;
		this.expiresAt = this.now() + tokens.accessExpiresIn * 1000;
		this.refreshToken = tokens.refreshToken;
		try {
			this.storage?.setItem(STORAGE_KEY, JSON.stringify({ refreshToken: tokens.refreshToken }));
		} catch {
			/* storage blocked — the session simply does not survive a reload */
		}
	}

	private restore(): void {
		if (!this.storage) return;
		try {
			const raw = this.storage.getItem(STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as { refreshToken?: unknown };
			if (typeof parsed.refreshToken === 'string' && parsed.refreshToken.length > 0) {
				this.refreshToken = parsed.refreshToken;
			}
		} catch {
			this.storage.removeItem(STORAGE_KEY);
		}
	}
}

function readLoginResult(payload: unknown): BdgoLoginResult | null {
	const unwrapped = unwrapGatewayEnvelope<unknown>(payload);
	if (!isRecord(unwrapped)) return null;
	const tokens = readTokens(unwrapped.tokens) ?? readTokens(unwrapped);
	if (!tokens) return null;
	const rawUser = isRecord(unwrapped.user)
		? unwrapped.user
		: isRecord(unwrapped.auth)
			? unwrapped.auth
			: {};
	const user = {
		pubkey: typeof rawUser.pubkey === 'string' ? rawUser.pubkey : '',
		...(typeof rawUser.npub === 'string' ? { npub: rawUser.npub } : {}),
		...(typeof rawUser.preferredLang === 'string' ? { preferredLang: rawUser.preferredLang } : {}),
		...(typeof rawUser.balanceUnits === 'string' ? { balanceUnits: rawUser.balanceUnits } : {}),
		...(typeof rawUser.appId === 'string' ? { appId: rawUser.appId } : {}),
		...(typeof rawUser.workspaceId === 'string' ? { workspaceId: rawUser.workspaceId } : {})
	};
	return { tokens, user };
}
