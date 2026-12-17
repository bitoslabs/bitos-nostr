import { beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import type { NostrSigner } from '$lib/auth/signer';
import { BdgoAuth } from './auth';

function memoryStore() {
	const memory = new Map<string, string>();
	return {
		getItem: (key: string) => memory.get(key) ?? null,
		setItem: (key: string, value: string) => void memory.set(key, value),
		removeItem: (key: string) => void memory.delete(key),
		keys: () => [...memory.keys()]
	};
}

function signer(): NostrSigner {
	const sk = generateSecretKey();
	return {
		getPublicKey: async () => getPublicKey(sk),
		sign: async (event) => finalizeEvent(event, sk),
		isAvailable: async () => true
	};
}

interface Call {
	url: string;
	body: Record<string, unknown> | null;
	headers: Record<string, string> | null;
}

function jsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), { status });
}

function setup(options: {
	verify?: () => Response;
	refresh?: () => Response;
	available?: boolean;
	appKey?: string;
}) {
	const calls: Call[] = [];
	const clock = { now: 1_000_000 };
	const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
		calls.push({
			url,
			body,
			headers: (init?.headers as Record<string, string> | undefined) ?? null
		});
		if (url.endsWith('/v1/auth/challenge')) {
			return jsonResponse({
				status: 'success',
				data: { challenge: 'chal-1', expiresAt: 'later' }
			});
		}
		if (url.endsWith('/v1/auth/verify')) {
			return (
				options.verify?.() ??
				jsonResponse({
					status: 'success',
					data: {
						tokens: tokens('access-1', 'refresh-1'),
						auth: { pubkey: 'a'.repeat(64), npub: 'npub1test', appId: 'bitos' }
					}
				})
			);
		}
		if (url.endsWith('/v1/auth/refresh')) {
			return (
				options.refresh?.() ??
				jsonResponse({ status: 'success', data: tokens('access-2', 'refresh-2') })
			);
		}
		if (url.endsWith('/v1/auth/logout-all')) {
			return jsonResponse({ ok: true, revoked: 1 });
		}
		if (url.endsWith('/v1/auth/logout')) {
			return jsonResponse({ ok: true });
		}
		throw new Error(`unexpected url ${url}`);
	};
	const store = memoryStore();
	const auth = new BdgoAuth({
		baseUrl: 'https://ai.test',
		appId: 'bitos',
		...(options.appKey ? { appKey: options.appKey } : {}),
		signer: () =>
			options.available === false
				? {
						getPublicKey: async () => 'pk',
						sign: async () => {
							throw new Error('no signer');
						},
						isAvailable: async () => false
					}
				: signer(),
		fetchImpl,
		storage: store,
		now: () => clock.now
	});
	return { auth, calls, store, clock };
}

function tokens(accessToken: string, refreshToken: string) {
	return { accessToken, refreshToken, accessExpiresIn: 900, refreshExpiresIn: 30 * 24 * 3600 };
}

describe('BdgoAuth', () => {
	beforeEach(() => vi.restoreAllMocks());

	it('logs in with a kind:22242 challenge event and caches the token', async () => {
		const { auth, calls, store } = setup({});

		expect(await auth.token()).toBe('access-1');
		expect(await auth.token()).toBe('access-1'); // cached, no second call
		expect(calls.map((call) => call.url)).toEqual([
			'https://ai.test/v1/auth/challenge',
			'https://ai.test/v1/auth/verify'
		]);

		const challengeCall = calls[0].body as { appId: string };
		expect(challengeCall.appId).toBe('bitos');
		const verify = calls[1].body as {
			event: Record<string, unknown>;
			appId: string;
			domain: string;
		};
		expect(verify.appId).toBe('bitos');
		expect(verify.domain).toBe('ai.test');
		expect(calls[1].headers?.['X-App-Id']).toBe('bitos');
		expect(verify.event.kind).toBe(22242);
		const tags = verify.event.tags as string[][];
		expect(tags).toEqual([
			['challenge', 'chal-1'],
			['domain', 'ai.test']
		]);
		expect(typeof verify.event.sig).toBe('string');

		expect(store.getItem('bitos:ai:auth')).toBe(JSON.stringify({ refreshToken: 'refresh-1' }));
	});

	it('refreshes after the access token expires', async () => {
		const { auth, calls, clock } = setup({});
		await auth.token();
		clock.now += 901_000;
		expect(await auth.token()).toBe('access-2');
		expect(calls.at(-1)?.url).toBe('https://ai.test/v1/auth/refresh');
		expect(calls.at(-1)?.body).toEqual({ refreshToken: 'refresh-1' });
	});

	it('falls back to a fresh login when refresh is rejected', async () => {
		const { auth, calls } = setup({
			refresh: () => jsonResponse({ error: { code: 'auth_error' } }, 401)
		});
		await auth.token();
		const refreshed = await auth.token(true);
		expect(refreshed).toBe('access-1');
		expect(calls.filter((call) => call.url.endsWith('/v1/auth/verify'))).toHaveLength(2);
	});

	it('restores a persisted refresh token and uses it', async () => {
		const store = memoryStore();
		store.setItem('bitos:ai:auth', JSON.stringify({ refreshToken: 'stored-refresh' }));
		const calls: Call[] = [];
		const auth = new BdgoAuth({
			baseUrl: 'https://ai.test',
			appId: 'bitos',
			signer,
			storage: store,
			now: () => 1,
			fetchImpl: async (input, init) => {
				const url = String(input);
				calls.push({
					url,
					body: init?.body ? JSON.parse(String(init.body)) : null,
					headers: (init?.headers as Record<string, string> | undefined) ?? null
				});
				if (url.endsWith('/v1/auth/refresh'))
					return jsonResponse({ tokens: tokens('access-9', 'r9') });
				return jsonResponse({}, 500);
			}
		});
		expect(await auth.token()).toBe('access-9');
		expect(calls.map((call) => call.url)).toEqual(['https://ai.test/v1/auth/refresh']);
	});

	it('accepts the legacy flat challenge/verify/refresh shapes', async () => {
		const store = memoryStore();
		const calls: Call[] = [];
		const auth = new BdgoAuth({
			baseUrl: 'https://legacy.test',
			appId: 'bitos',
			signer,
			storage: store,
			now: () => 1_000_000,
			fetchImpl: async (input, init) => {
				const url = String(input);
				calls.push({
					url,
					body: init?.body ? JSON.parse(String(init.body)) : null,
					headers: (init?.headers as Record<string, string> | undefined) ?? null
				});
				if (url.endsWith('/v1/auth/challenge')) return jsonResponse({ challenge: 'c1' });
				if (url.endsWith('/v1/auth/verify')) {
					return jsonResponse({ tokens: tokens('a1', 'r1'), user: { pubkey: 'pk' } });
				}
				if (url.endsWith('/v1/auth/refresh')) {
					return jsonResponse({ tokens: tokens('a2', 'r2') });
				}
				return jsonResponse({}, 500);
			}
		});
		expect(await auth.token()).toBe('a1');
		expect(await auth.token(true)).toBe('a2');
		expect(calls[1].body).toMatchObject({ appId: 'bitos', domain: 'legacy.test' });
	});

	it('refuses to log in without an available signer', async () => {
		const { auth } = setup({ available: false });
		await expect(auth.token()).rejects.toMatchObject({ code: 'auth_error' });
	});

	it('sends X-App-Key at sign-in when configured', async () => {
		const { auth, calls } = setup({ appKey: 'app-secret' });
		await auth.token();
		const verify = calls.find((call) => call.url.endsWith('/v1/auth/verify'));
		expect(verify?.headers?.['X-App-Key']).toBe('app-secret');
	});

	it('logout() revokes the refresh session and clears storage', async () => {
		const { auth, calls, store } = setup({});
		await auth.token();
		await auth.logout();

		const logout = calls.find((call) => call.url.endsWith('/v1/auth/logout'));
		expect(logout?.body).toEqual({ refreshToken: 'refresh-1' });
		expect(store.getItem('bitos:ai:auth')).toBeNull();
		expect(auth.hasSession).toBe(false);
	});

	it('logoutAll() refreshes, then revokes every session with the Bearer token', async () => {
		const { auth, calls, store } = setup({});
		await auth.token();
		await auth.logoutAll();

		expect(calls.map((call) => call.url)).toEqual([
			'https://ai.test/v1/auth/challenge',
			'https://ai.test/v1/auth/verify',
			'https://ai.test/v1/auth/refresh',
			'https://ai.test/v1/auth/logout-all'
		]);
		const logoutAll = calls.find((call) => call.url.endsWith('/v1/auth/logout-all'));
		expect(logoutAll?.headers?.Authorization).toBe('Bearer access-2');
		expect(store.getItem('bitos:ai:auth')).toBeNull();
		expect(auth.hasSession).toBe(false);
	});

	it('clear() drops the cached session and storage', async () => {
		const { auth, store } = setup({});
		await auth.token();
		expect(auth.hasSession).toBe(true);
		auth.clear();
		expect(auth.hasSession).toBe(false);
		expect(store.getItem('bitos:ai:auth')).toBeNull();
	});

	it('concurrent callers share one login', async () => {
		const { auth, calls } = setup({});
		const [first, second] = await Promise.all([auth.token(), auth.token()]);
		expect(first).toBe('access-1');
		expect(second).toBe('access-1');
		expect(calls.filter((call) => call.url.endsWith('/v1/auth/challenge'))).toHaveLength(1);
	});
});
