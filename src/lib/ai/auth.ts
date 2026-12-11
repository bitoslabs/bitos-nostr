/**
 * Nostr authentication for the built-in Bitdigo AI service.
 *
 * Flow (per bdgo-ai-service `docs/nostr-auth.md`):
 *   POST /v1/auth/challenge → sign kind:22242 (challenge + domain tags)
 *   → POST /v1/auth/verify { event, challenge, appId, domain } → JWT pair.
 *
 * The app id is **bound into the JWT**, so it must be sent at verify time.
 * The access token (15 min) stays in memory; only the refresh token is
 * persisted, and only on this device.
 */
import { browser } from '$app/environment';
import { activeSigner, type NostrSigner, type UnsignedEvent } from '$lib/auth/signer';
import { AiError } from './transport/types';

const STORAGE_KEY = 'bitos:ai:auth';
const EXPIRY_SKEW_MS = 30_000;

export interface BdgoTokens {
	accessToken: string;
	refreshToken: string;
	accessExpiresIn: number;
	refreshExpiresIn: number;
}

export interface BdgoLoginResult {
	tokens: BdgoTokens;
	user: { pubkey: string; npub?: string; preferredLang?: string; balanceUnits?: string };
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface BdgoAuthOptions {
	baseUrl: string;
	appId: string;
	/** Required on `/v1/auth/verify` when the service enforces app keys. */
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

export class BdgoAuth {
	private readonly baseUrl: string;
	private readonly appId: string;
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
		this.appKey = options.appKey?.trim() || null;
		this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
		this.storage = options.storage === undefined ? browserStorage() : options.storage;
		this.now = options.now ?? (() => Date.now());
		this.signerFactory = options.signer ?? (() => activeSigner());
		this.restore();
	}

	/** The host the challenge event must name in its `domain` tag. */
	get domain(): string {
		try {
			return new URL(this.baseUrl).host;
		} catch {
			return 'ai.bitdigo.com';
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
		this.pending ??= this.obtain(forceRefresh).finally(() => {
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

	private async obtain(forceRefresh: boolean): Promise<string> {
		if (!forceRefresh && this.refreshToken) {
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
		const challengeResponse = await this.fetchImpl(`${this.baseUrl}/v1/auth/challenge`, {
			method: 'POST',
			headers: { Accept: 'application/json' }
		});
		if (!challengeResponse.ok) {
			throw new AiError(
				'auth_error',
				'Could not start the AI sign-in challenge',
				challengeResponse.status
			);
		}
		const challengeBody = (await challengeResponse.json()) as { challenge?: string };
		if (!challengeBody.challenge) {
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
				['challenge', challengeBody.challenge],
				['domain', this.domain]
			],
			content: 'Sign in to Bitdigo AI'
		};
		const event = await signer.sign(unsigned);

		const verifyResponse = await this.fetchImpl(`${this.baseUrl}/v1/auth/verify`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				...(this.appKey ? { 'X-App-Key': this.appKey } : {})
			},
			body: JSON.stringify({
				event,
				challenge: challengeBody.challenge,
				appId: this.appId,
				domain: this.domain
			})
		});
		if (!verifyResponse.ok) {
			throw new AiError('auth_error', 'AI sign-in was rejected', verifyResponse.status);
		}
		const verified = (await verifyResponse.json()) as BdgoLoginResult;
		this.applyTokens(verified.tokens);
		return verified.tokens.accessToken;
	}

	private async refresh(refreshToken: string): Promise<string> {
		const response = await this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ refreshToken })
		});
		if (!response.ok) {
			throw new AiError('auth_error', 'AI session expired', response.status);
		}
		const body = (await response.json()) as { tokens?: BdgoTokens };
		if (!body.tokens?.accessToken) {
			throw new AiError('auth_error', 'AI session refresh returned no token', 502);
		}
		this.applyTokens(body.tokens);
		return body.tokens.accessToken;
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
