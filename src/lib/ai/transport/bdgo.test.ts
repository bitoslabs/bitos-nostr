import { describe, expect, it, vi } from 'vitest';
import { BdgoAdapter } from './bdgo';
import { AiError, type AiChatRequest } from './types';
import type { BdgoAuth } from '../auth';

function sseResponse(frames: string[]): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const frame of frames) controller.enqueue(encoder.encode(frame));
			controller.close();
		}
	});
	return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function jsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

function fakeAuth(token = 'tok-1') {
	const tokenFn = vi.fn(async () => token);
	return { auth: { token: tokenFn } as unknown as BdgoAuth, tokenFn };
}

const REQUEST: AiChatRequest = {
	messages: [{ role: 'user', content: 'hi' }],
	lang: 'en',
	tier: 'fast'
};

describe('BdgoAdapter.chat', () => {
	it('maps SSE frames to events and stops at done', async () => {
		const frames = [
			'event: delta\ndata: {"text":"Hel"}\n\n',
			'event: delta\ndata: {"text":"lo"}\n\n',
			'event: usage\ndata: {"costUnits":"2","balanceUnits":"98","model":"m","provider":"opencode","freeTier":true,"promptTokens":10,"completionTokens":4}\n\n',
			'event: done\ndata: {"ok":true}\n\n',
			'event: delta\ndata: {"text":"ignored"}\n\n'
		];
		const fetchImpl = vi.fn(async () => sseResponse(frames));
		const { auth } = fakeAuth();
		const adapter = new BdgoAdapter({
			auth,
			baseUrl: 'https://ai.test',
			fetchImpl,
			requestId: () => 'req-1'
		});

		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);

		expect(events).toEqual([
			{ type: 'delta', text: 'Hel' },
			{ type: 'delta', text: 'lo' },
			{
				type: 'usage',
				costUnits: '2',
				balanceUnits: '98',
				model: 'm',
				provider: 'opencode',
				freeTier: true,
				promptTokens: 10,
				completionTokens: 4
			},
			{ type: 'done' }
		]);
	});

	it('keeps tool-call arguments as the raw JSON string', async () => {
		const frames = [
			'event: tool_call\ndata: {"id":"c1","name":"get_studio_state","arguments":"{\\"x\\":1}"}\n\n'
		];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () => sseResponse(frames)
		});
		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);
		expect(events).toEqual([
			{
				type: 'tool_call',
				call: { id: 'c1', name: 'get_studio_state', arguments: '{"x":1}' }
			}
		]);
	});

	it('sends authorization, a fresh request id, and zeroRetention by default', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({ url: String(input), init: init ?? {} });
			return sseResponse(['event: done\ndata: {}\n\n']);
		};
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl,
			requestId: () => 'req-42'
		});
		for await (const _event of adapter.chat(REQUEST, new AbortController().signal)) void _event;

		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('https://ai.test/v1/ai/chat');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer tok-1');
		expect(headers['X-Request-Id']).toBe('req-42');
		const body = JSON.parse(String(calls[0].init.body));
		expect(body.zeroRetention).toBe(true);
		expect(body.lang).toBe('en');
	});

	it('surfaces an SSE error frame as an error event', async () => {
		const frames = ['event: error\ndata: {"code":"payment_required","message":"top up"}\n\n'];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () => sseResponse(frames)
		});
		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);
		expect(events).toEqual([{ type: 'error', code: 'payment_required', message: 'top up' }]);
	});

	it('maps a 402 response to payment_required', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () =>
				jsonResponse({ error: { code: 'payment_required', message: 'Not enough credits' } }, 402)
		});
		const run = async () => {
			for await (const _event of adapter.chat(REQUEST, new AbortController().signal)) void _event;
		};
		await expect(run()).rejects.toMatchObject({ code: 'payment_required', status: 402 });
	});

	it('refreshes the token once on 401 and retries', async () => {
		const tokenFn = vi
			.fn<() => Promise<string>>()
			.mockResolvedValueOnce('old')
			.mockResolvedValueOnce('new');
		const auth = { token: tokenFn } as unknown as BdgoAuth;
		let attempt = 0;
		const fetchImpl = vi.fn(async () => {
			attempt += 1;
			if (attempt === 1) return new Response('{}', { status: 401 });
			return sseResponse(['event: done\ndata: {}\n\n']);
		});
		const adapter = new BdgoAdapter({ auth, baseUrl: 'https://ai.test', fetchImpl });

		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);

		expect(tokenFn).toHaveBeenCalledTimes(2);
		expect(tokenFn).toHaveBeenLastCalledWith(true);
		expect(events).toEqual([{ type: 'done' }]);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});
});

describe('BdgoAdapter.balance', () => {
	it('reads balance and free tier', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () =>
				jsonResponse({
					balanceUnits: '120',
					scope: 'personal',
					freeTier: { limit: 2, used: 0, remaining: 2, resetsAt: '2026-12-12T00:00:00.000Z' }
				})
		});
		expect(await adapter.balance()).toMatchObject({
			balanceUnits: '120',
			scope: 'personal',
			freeTier: { remaining: 2 }
		});
	});

	it('rejects a malformed balance payload', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () => jsonResponse({ nope: true })
		});
		await expect(adapter.balance()).rejects.toBeInstanceOf(AiError);
	});
});

describe('BdgoAdapter billing', () => {
	const order = {
		id: 'o-1',
		rail: 'lightning',
		provider: 'blink',
		currency: 'SAT',
		amountMinor: '1000',
		creditsToGrant: '1000',
		status: 'pending'
	};

	it('lists packs and payment rails', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () =>
				jsonResponse({
					packs: [
						{
							id: 'starter',
							label: 'Starter',
							credits: '1000',
							prices: { SAT: '1000', LAK: '2500', THB: '35' }
						}
					],
					paymentMethods: { rails: ['lightning', 'bank_qr'] }
				})
		});
		const packs = await adapter.packs();
		expect(packs.packs[0].id).toBe('starter');
		expect(packs.paymentMethods.rails).toEqual(['lightning', 'bank_qr']);
	});

	it('creates a Lightning invoice with an idempotency key', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async (input, init) => {
				calls.push({ url: String(input), init: init ?? {} });
				return jsonResponse({ order, invoice: 'lnbc1000', provider: 'blink' });
			}
		});
		const result = await adapter.topUpLightning({ packId: 'starter', idempotencyKey: 'idem-1' });
		expect(result.invoice).toBe('lnbc1000');
		expect(calls[0].url).toBe('https://ai.test/v1/billing/topup/lightning');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers['Idempotency-Key']).toBe('idem-1');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ packId: 'starter' });
	});

	it('creates a bank QR order with the chosen currency', async () => {
		const calls: Array<{ body: Record<string, unknown> }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async (_input, init) => {
				calls.push({ body: JSON.parse(String(init?.body ?? '{}')) });
				return jsonResponse({
					order: { ...order, rail: 'bank_qr' },
					qrString: '000201',
					provider: 'laoqr'
				});
			}
		});
		const result = await adapter.topUpBankQr({ currency: 'THB', packId: 'shop' });
		expect(result.qrString).toBe('000201');
		expect(calls[0].body).toEqual({ currency: 'THB', packId: 'shop' });
	});

	it('unwraps the order response', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () => jsonResponse({ order: { ...order, status: 'paid' } })
		});
		expect((await adapter.order('o-1')).status).toBe('paid');
	});

	it('posts a slip data URL', async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async (input, init) => {
				calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
				return jsonResponse({ status: 'manual_review', autoApproved: false });
			}
		});
		const result = await adapter.submitSlip('o-1', 'data:image/jpeg;base64,abc');
		expect(result.status).toBe('manual_review');
		expect(calls[0].url).toBe('https://ai.test/v1/billing/orders/o-1/slip');
		expect(calls[0].body).toEqual({ imageDataUrl: 'data:image/jpeg;base64,abc' });
	});

	it('maps a 402 top-up failure to payment_required', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () =>
				jsonResponse({ error: { code: 'payment_required', message: 'nope' } }, 402)
		});
		await expect(adapter.topUpLightning({ packId: 'starter' })).rejects.toMatchObject({
			code: 'payment_required',
			status: 402
		});
	});

	it('lists and claims gifts', async () => {
		const gift = {
			id: 'g-1',
			audience: 'all',
			appId: null,
			title: 'Welcome gift',
			message: null,
			amountUnits: '500',
			maxClaims: null,
			claimedCount: 0,
			remainingClaims: null,
			startsAt: '2026-01-01T00:00:00.000Z',
			expiresAt: null,
			status: 'active',
			createdAt: '2026-01-01T00:00:00.000Z'
		};
		const calls: string[] = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async (input) => {
				calls.push(String(input));
				if (String(input).endsWith('/v1/billing/gifts')) {
					return jsonResponse({ gifts: [gift], claimed: [] });
				}
				return jsonResponse({
					gift,
					claim: {
						id: 'c-1',
						giftId: 'g-1',
						amountUnits: '500',
						ledgerId: 'l-1',
						claimedAt: '2026-01-01T00:00:00.000Z'
					},
					applied: true,
					balanceUnits: '620',
					scope: 'personal'
				});
			}
		});

		expect((await adapter.gifts()).gifts[0].id).toBe('g-1');
		const claim = await adapter.claimGift('g-1');
		expect(claim.balanceUnits).toBe('620');
		expect(claim.applied).toBe(true);
		expect(calls[1]).toBe('https://ai.test/v1/billing/gifts/g-1/claim');
	});

	it('rejects a malformed gifts payload', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async () => jsonResponse({ nope: true })
		});
		await expect(adapter.gifts()).rejects.toBeInstanceOf(AiError);
	});
});

describe('BdgoAdapter transcribe', () => {
	it('posts base64 audio with a fresh request id', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://ai.test',
			fetchImpl: async (input, init) => {
				calls.push({ url: String(input), init: init ?? {} });
				return jsonResponse({ text: 'hello from the clip' });
			},
			requestId: () => 'req-tr'
		});
		const result = await adapter.transcribe({
			audioBase64: 'UklGRg==',
			mimeType: 'audio/wav',
			fileName: 'clip.wav',
			lang: 'en'
		});
		expect(result.text).toBe('hello from the clip');
		expect(calls[0].url).toBe('https://ai.test/v1/ai/transcribe');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers['X-Request-Id']).toBe('req-tr');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({
			audioBase64: 'UklGRg==',
			mimeType: 'audio/wav',
			fileName: 'clip.wav',
			lang: 'en'
		});
	});
});
