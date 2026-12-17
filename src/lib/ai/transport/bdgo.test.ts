import { describe, expect, it, vi } from 'vitest';
import { BdgoAdapter } from './bdgo';
import { AiError, type AiChatRequest } from './types';
import type { BdgoAuth } from '../auth';

function sseResponse(frames: string[], headers: Record<string, string> = {}): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const frame of frames) controller.enqueue(encoder.encode(frame));
			controller.close();
		}
	});
	return new Response(body, {
		status: 200,
		headers: { 'Content-Type': 'text/event-stream', ...headers }
	});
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

describe('BdgoAdapter.chat (gateway OpenAI surface)', () => {
	it('maps OpenAI SSE chunks to events and stops at [DONE]', async () => {
		const frames = [
			'data: {"model":"bitos-fast","choices":[{"delta":{"content":"Hel"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"get_studio_state","arguments":"{\\"x\\":1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
			'data: {"usage":{"prompt_tokens":10,"completion_tokens":4}}\n\n',
			'data: [DONE]\n\n',
			'data: {"choices":[{"delta":{"content":"ignored"}}]}\n\n'
		];
		const fetchImpl = vi.fn(async () => sseResponse(frames, { 'x-credits-used': '2' }));
		const { auth } = fakeAuth();
		const adapter = new BdgoAdapter({
			auth,
			baseUrl: 'https://api.test',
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
				type: 'tool_call',
				call: { id: 'c1', name: 'get_studio_state', arguments: '{"x":1}' }
			},
			{
				type: 'usage',
				costUnits: '2',
				balanceUnits: '',
				model: 'bitos-fast',
				provider: 'bitos',
				freeTier: false,
				promptTokens: 10,
				completionTokens: 4
			},
			{ type: 'done' }
		]);
	});

	it('sends authorization, request id, and OpenAI tool/context wire shape', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({ url: String(input), init: init ?? {} });
			return sseResponse(['data: [DONE]\n\n']);
		};
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl,
			requestId: () => 'req-42'
		});
		const request: AiChatRequest = {
			...REQUEST,
			model: 'bitos-fast',
			context: 'clip is 10s',
			tools: [
				{
					name: 'get_studio_state',
					description: 'read',
					parameters: { type: 'object', properties: {} }
				}
			]
		};
		for await (const _event of adapter.chat(request, new AbortController().signal)) void _event;

		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('https://api.test/v1/chat/completions');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer tok-1');
		expect(headers['X-Request-Id']).toBe('req-42');
		const body = JSON.parse(String(calls[0].init.body));
		expect(body.model).toBe('bitos-fast');
		expect(body.stream).toBe(true);
		expect(body.stream_options).toEqual({ include_usage: true });
		expect(body.zeroRetention).toBeUndefined();
		expect(body.tools).toEqual([
			{
				type: 'function',
				function: {
					name: 'get_studio_state',
					description: 'read',
					parameters: { type: 'object', properties: {} }
				}
			}
		]);
		expect(body.tool_choice).toBe('auto');
		expect(body.messages[0].content).toContain('<project_context>');
		expect(body.messages[0].content).toContain('clip is 10s');
	});

	it('defaults the model from tier when none is supplied', async () => {
		const bodies: Array<Record<string, unknown>> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async (_input, init) => {
				bodies.push(JSON.parse(String(init?.body ?? '{}')));
				return sseResponse(['data: [DONE]\n\n']);
			}
		});
		for await (const _event of adapter.chat(
			{ messages: [{ role: 'user', content: 'hi' }], lang: 'en', tier: 'reasoning' },
			new AbortController().signal
		))
			void _event;
		expect(bodies[0].model).toBe('bitos-reasoning');
	});

	it('surfaces an SSE error chunk as an error event', async () => {
		const frames = ['data: {"error":{"code":"rate_limited","message":"slow down"}}\n\n'];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () => sseResponse(frames)
		});
		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);
		expect(events).toEqual([{ type: 'error', code: 'rate_limited', message: 'slow down' }]);
	});

	it('maps the gateway 402 envelope to payment_required', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () =>
				jsonResponse(
					{
						status: 'error',
						error: { code: 'INSUFFICIENT_CREDITS', message: 'Not enough credits' }
					},
					402
				)
		});
		const run = async () => {
			for await (const _event of adapter.chat(REQUEST, new AbortController().signal)) void _event;
		};
		await expect(run()).rejects.toMatchObject({
			code: 'payment_required',
			status: 402
		});
	});

	it('reads a non-streaming OpenAI completion response', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () =>
				jsonResponse({
					model: 'bitos-fast',
					choices: [
						{
							message: {
								role: 'assistant',
								content: 'hello',
								tool_calls: [{ id: 'c1', function: { name: 'list_captions', arguments: '{}' } }]
							}
						}
					],
					usage: { prompt_tokens: 3, completion_tokens: 2 }
				})
		});
		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);
		expect(events).toEqual([
			{ type: 'delta', text: 'hello' },
			{ type: 'tool_call', call: { id: 'c1', name: 'list_captions', arguments: '{}' } },
			{
				type: 'usage',
				costUnits: '0',
				balanceUnits: '',
				model: 'bitos-fast',
				provider: 'bitos',
				freeTier: false,
				promptTokens: 3,
				completionTokens: 2
			},
			{ type: 'done' }
		]);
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
			return sseResponse(['data: [DONE]\n\n']);
		});
		const adapter = new BdgoAdapter({ auth, baseUrl: 'https://api.test', fetchImpl });

		const events = [];
		for await (const event of adapter.chat(REQUEST, new AbortController().signal))
			events.push(event);

		expect(tokenFn).toHaveBeenCalledTimes(2);
		expect(tokenFn).toHaveBeenLastCalledWith(true);
		expect(events).toEqual([{ type: 'done' }]);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});
});

describe('BdgoAdapter models & balance', () => {
	it('maps the gateway OpenAI model catalog', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () =>
				jsonResponse({
					object: 'list',
					data: [
						{
							id: 'bitos-fast',
							owned_by: 'bitos',
							provider: 'bitos',
							label: 'BitOS Fast',
							max_output_tokens: 4096
						},
						{ id: 'openai:gpt-4o-mini', owned_by: 'openai' }
					]
				})
		});
		const models = await adapter.listModels();
		expect(models.map((model) => model.key)).toEqual(['bitos-fast', 'openai:gpt-4o-mini']);
		expect(models[0]).toMatchObject({
			provider: 'bitos',
			label: 'BitOS Fast',
			maxOutputTokens: 4096
		});
	});

	it('reads the gateway credits balance envelope', async () => {
		const calls: string[] = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async (input) => {
				calls.push(String(input));
				return jsonResponse({
					status: 'success',
					data: { available: 120, reserved: 5 }
				});
			}
		});
		expect(await adapter.balance()).toMatchObject({
			balanceUnits: '120',
			scope: 'personal'
		});
		expect(calls[0]).toBe('https://api.test/v1/credits/balance');
	});

	it('falls back to the legacy balance shape when /v1/credits/balance is missing', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async (input) => {
				if (String(input).endsWith('/v1/credits/balance')) return jsonResponse({}, 404);
				return jsonResponse({
					balanceUnits: '120',
					scope: 'personal',
					freeTier: { limit: 2, used: 0, remaining: 2, resetsAt: '2026-12-12T00:00:00.000Z' }
				});
			}
		});
		expect(await adapter.balance()).toMatchObject({
			balanceUnits: '120',
			freeTier: { remaining: 2 }
		});
	});

	it('rejects a malformed balance payload', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () => jsonResponse({ status: 'success', data: { nope: true } })
		});
		await expect(adapter.balance()).rejects.toBeInstanceOf(AiError);
	});
});

describe('BdgoAdapter billing & gifts', () => {
	const order = {
		id: 'o-1',
		rail: 'lightning',
		provider: 'blink',
		currency: 'SAT',
		amountMinor: '1000',
		creditsToGrant: '1000',
		status: 'pending'
	};

	it('lists legacy packs and payment rails', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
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
			baseUrl: 'https://api.test',
			fetchImpl: async (input, init) => {
				calls.push({ url: String(input), init: init ?? {} });
				return jsonResponse({ order, invoice: 'lnbc1000', provider: 'blink' });
			}
		});
		const result = await adapter.topUpLightning({ packId: 'starter', idempotencyKey: 'idem-1' });
		expect(result.invoice).toBe('lnbc1000');
		expect(calls[0].url).toBe('https://api.test/v1/billing/topup/lightning');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers['Idempotency-Key']).toBe('idem-1');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ packId: 'starter' });
	});

	it('creates a bank QR order with the chosen currency', async () => {
		const calls: Array<{ body: Record<string, unknown> }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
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
			baseUrl: 'https://api.test',
			fetchImpl: async () => jsonResponse({ order: { ...order, status: 'paid' } })
		});
		expect((await adapter.order('o-1')).status).toBe('paid');
	});

	it('posts a slip data URL', async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async (input, init) => {
				calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
				return jsonResponse({ status: 'manual_review', autoApproved: false });
			}
		});
		const result = await adapter.submitSlip('o-1', 'data:image/jpeg;base64,abc');
		expect(result.status).toBe('manual_review');
		expect(calls[0].url).toBe('https://api.test/v1/billing/orders/o-1/slip');
		expect(calls[0].body).toEqual({ imageDataUrl: 'data:image/jpeg;base64,abc' });
	});

	it('maps a 402 top-up failure to payment_required', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () =>
				jsonResponse({ error: { code: 'payment_required', message: 'nope' } }, 402)
		});
		await expect(adapter.topUpLightning({ packId: 'starter' })).rejects.toMatchObject({
			code: 'payment_required',
			status: 402
		});
	});

	it('maps gateway gift campaigns and claims', async () => {
		const gift = {
			id: '11111111-1111-1111-1111-111111111111',
			title: 'Welcome gift',
			description: 'A small thank-you',
			credits: 500,
			targetType: 'all',
			claimsCount: 0,
			startsAt: '2026-01-01T00:00:00.000Z',
			createdBy: 'admin',
			createdAt: '2026-01-01T00:00:00.000Z'
		};
		const calls: string[] = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async (input) => {
				const url = String(input);
				calls.push(url);
				if (url.endsWith('/v1/billing/gifts')) {
					return jsonResponse({
						status: 'success',
						data: { gifts: [{ ...gift, claimable: true }], claimed: [] }
					});
				}
				if (url.endsWith('/v1/credits/balance')) {
					return jsonResponse({ status: 'success', data: { available: 620, reserved: 0 } });
				}
				return jsonResponse({
					status: 'success',
					data: {
						gift,
						claim: {
							id: 'c-1',
							giftId: gift.id,
							pubkey: 'pk',
							appId: 'bitos',
							credits: 500,
							claimedAt: '2026-01-01T00:00:00.000Z'
						},
						applied: true,
						scope: 'personal'
					}
				});
			}
		});

		const list = await adapter.gifts();
		expect(list.gifts[0]).toMatchObject({
			id: gift.id,
			title: 'Welcome gift',
			message: 'A small thank-you',
			amountUnits: '500',
			claimable: true
		});
		const claim = await adapter.claimGift(gift.id);
		expect(claim.balanceUnits).toBe('620');
		expect(claim.applied).toBe(true);
		expect(claim.claim.amountUnits).toBe('500');
		expect(calls[1]).toBe(`https://api.test/v1/billing/gifts/${gift.id}/claim`);
	});

	it('rejects a malformed gifts payload', async () => {
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			fetchImpl: async () => jsonResponse({ nope: true })
		});
		await expect(adapter.gifts()).rejects.toBeInstanceOf(AiError);
	});

	it('uses bitdigo-platform checkout, invoice polling, and slip verify when packs returns an array', async () => {
		const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
		const invoice = {
			id: '22222222-2222-2222-2222-222222222222',
			paymentRail: 'bitos_pay',
			provider: 'bitos_pay',
			currency: 'SAT',
			amountMinor: 30000,
			creditsToGrant: 2500,
			status: 'pending',
			qrString: 'lnbc300u1test',
			createdAt: '2026-12-17T00:00:00.000Z'
		};
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
			requestId: () => 'idem-12345678',
			fetchImpl: async (input, init) => {
				const url = String(input);
				const body = init?.body ? JSON.parse(String(init.body)) : undefined;
				calls.push({ url, method: init?.method, body });
				if (url.endsWith('/v1/billing/packs')) {
					return jsonResponse({
						status: 'success',
						data: [
							{
								id: 'starter-pack',
								label: '2,500 credits',
								credits: 2500,
								prices: { USD: 1900, LAK: 430000, THB: 690, SAT: 30000 }
							}
						]
					});
				}
				if (url.endsWith('/v1/billing/settings')) {
					return jsonResponse({
						status: 'success',
						data: {
							allowedCurrencies: ['LAK', 'SAT', 'THB', 'USD'],
							enabledRails: ['bank_qr', 'bitos_pay', 'stripe']
						}
					});
				}
				if (url.endsWith('/v1/billing/checkout')) {
					return jsonResponse({
						status: 'success',
						data: {
							invoice,
							session: { provider: 'bitos_pay', qrString: 'lnbc300u1test' }
						}
					});
				}
				if (url.endsWith(`/v1/billing/invoices/${invoice.id}`)) {
					return jsonResponse({ status: 'success', data: { ...invoice, status: 'paid' } });
				}
				if (url.endsWith('/v1/billing/slips/verify')) {
					return jsonResponse({
						status: 'success',
						data: { invoice: { ...invoice, status: 'paid' }, settled: true }
					});
				}
				return jsonResponse({}, 404);
			}
		});

		const packs = await adapter.packs();
		expect(packs.packs).toEqual([
			{
				id: 'starter-pack',
				label: '2,500 credits',
				credits: '2500',
				prices: { SAT: '30000', LAK: '430000', THB: '690' }
			}
		]);
		expect(packs.paymentMethods.rails).toEqual(['lightning', 'bank_qr']);

		const topUp = await adapter.topUpLightning({ packId: 'starter-pack' });
		expect(topUp.invoice).toBe('lnbc300u1test');
		expect(topUp.order.id).toBe(invoice.id);
		expect(topUp.order.rail).toBe('lightning');

		const polled = await adapter.order(invoice.id);
		expect(polled.status).toBe('paid');

		const slip = await adapter.submitSlip(invoice.id, 'data:image/png;base64,abc');
		expect(slip.status).toBe('paid');
		expect(slip.autoApproved).toBe(true);

		expect(calls.map((c) => c.url)).toEqual([
			'https://api.test/v1/billing/packs',
			'https://api.test/v1/billing/settings',
			'https://api.test/v1/billing/checkout',
			`https://api.test/v1/billing/invoices/${invoice.id}`,
			'https://api.test/v1/billing/slips/verify'
		]);
	});
});

describe('BdgoAdapter transcribe', () => {
	it('posts base64 audio with a fresh request id', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const adapter = new BdgoAdapter({
			auth: fakeAuth().auth,
			baseUrl: 'https://api.test',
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
		expect(calls[0].url).toBe('https://api.test/v1/ai/transcribe');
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
