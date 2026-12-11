import { describe, expect, it } from 'vitest';
import { OpenAiCompatAdapter } from './openai-compat';
import type { AiChatRequest } from './types';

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
	return new Response(JSON.stringify(payload), { status });
}

const REQUEST: AiChatRequest = {
	messages: [{ role: 'user', content: 'hi' }],
	lang: 'en',
	model: 'gpt-4o-mini',
	tools: [
		{
			name: 'get_studio_state',
			description: 'read',
			parameters: { type: 'object', properties: {} }
		}
	]
};

function adapter(fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
	return new OpenAiCompatAdapter({
		id: 'openai',
		baseUrl: 'https://api.openai.com/v1',
		apiKey: () => 'sk-test',
		model: () => 'gpt-4o-mini',
		fetchImpl
	});
}

describe('OpenAiCompatAdapter.chat', () => {
	it('streams content, accumulates tool calls, and reports usage', async () => {
		const frames = [
			'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"get_studio_state","arguments":"{\\"x\\":"}}]}}]}\n\n',
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
			'data: {"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n',
			'data: [DONE]\n\n'
		];
		const events = [];
		for await (const event of adapter(async () => sseResponse(frames)).chat(
			REQUEST,
			new AbortController().signal
		)) {
			events.push(event);
		}

		expect(events.slice(0, 2)).toEqual([
			{ type: 'delta', text: 'Hel' },
			{ type: 'delta', text: 'lo' }
		]);
		expect(events).toEqual(
			expect.arrayContaining([
				{
					type: 'tool_call',
					call: { id: 'call_a', name: 'get_studio_state', arguments: '{"x":1}' }
				},
				expect.objectContaining({
					type: 'usage',
					promptTokens: 10,
					completionTokens: 5,
					costUnits: '0'
				}),
				{ type: 'done' }
			])
		);
	});

	it('maps messages and tools into the OpenAI wire shape', async () => {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const instance = adapter(async (input, init) => {
			calls.push({ url: String(input), init: init ?? {} });
			return sseResponse(['data: [DONE]\n\n']);
		});

		const request: AiChatRequest = {
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: 'look' },
						{ type: 'image', imageUrl: 'data:image/jpeg;base64,x' }
					]
				},
				{
					role: 'assistant',
					content: '',
					toolCalls: [{ id: 'c1', name: 'list_captions', arguments: '{}' }]
				},
				{ role: 'tool', toolCallId: 'c1', name: 'list_captions', content: '{"ok":true}' }
			],
			lang: 'en',
			model: 'gpt-4o-mini',
			tools: REQUEST.tools
		};

		for await (const _event of instance.chat(request, new AbortController().signal)) void _event;

		expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
		const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
		const messages = body.messages as Array<Record<string, unknown>>;
		expect(messages[0]).toEqual({
			role: 'user',
			content: [
				{ type: 'text', text: 'look' },
				{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,x' } }
			]
		});
		expect(messages[1]).toMatchObject({
			role: 'assistant',
			tool_calls: [
				{ id: 'c1', type: 'function', function: { name: 'list_captions', arguments: '{}' } }
			]
		});
		expect(messages[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' });
		expect(body.tool_choice).toBe('auto');
		expect(body.stream).toBe(true);
		expect(body.stream_options).toEqual({ include_usage: true });
	});

	it('omits stream_options for custom endpoints', async () => {
		const calls: Array<{ init: RequestInit }> = [];
		const instance = new OpenAiCompatAdapter({
			id: 'custom',
			baseUrl: 'https://llm.local/v1',
			apiKey: () => 'k',
			model: () => 'm',
			supportsUsage: false,
			fetchImpl: async (_input, init) => {
				calls.push({ init: init ?? {} });
				return sseResponse(['data: [DONE]\n\n']);
			}
		});
		for await (const _event of instance.chat(REQUEST, new AbortController().signal)) void _event;
		const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
		expect(body.stream_options).toBeUndefined();
	});

	it('fails fast without a key', async () => {
		const instance = new OpenAiCompatAdapter({
			id: 'deepseek',
			baseUrl: 'https://api.deepseek.com/v1',
			apiKey: () => null,
			model: () => 'deepseek-chat',
			fetchImpl: async () => sseResponse(['data: [DONE]\n\n'])
		});
		const run = async () => {
			for await (const _event of instance.chat(REQUEST, new AbortController().signal)) void _event;
		};
		await expect(run()).rejects.toMatchObject({ code: 'auth_error' });
	});

	it('maps auth and rate-limit failures', async () => {
		const unauthorized = adapter(async () =>
			jsonResponse({ error: { message: 'Incorrect API key provided' } }, 401)
		);
		await expect(unauthorized.listModels()).rejects.toMatchObject({
			code: 'auth_error',
			status: 401
		});

		const limited = adapter(async () => jsonResponse({ error: { message: 'slow down' } }, 429));
		await expect(limited.listModels()).rejects.toMatchObject({ code: 'rate_limited' });
	});

	it('lists models and maps them to registry-style entries', async () => {
		const instance = adapter(async () =>
			jsonResponse({ data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4o' }] })
		);
		const models = await instance.listModels();
		expect(models.map((model) => model.id)).toEqual(['gpt-4o-mini', 'gpt-4o']);
		expect(models[0].key).toBe('openai:gpt-4o-mini');
	});

	it('adds OpenRouter attribution headers', async () => {
		const calls: Array<{ headers: Record<string, string> }> = [];
		const instance = new OpenAiCompatAdapter({
			id: 'openrouter',
			baseUrl: 'https://openrouter.ai/api/v1',
			apiKey: () => 'sk-or-x',
			model: () => 'openai/gpt-4o-mini',
			extraHeaders: () => ({ 'X-Title': 'BitOS Meme Studio' }),
			fetchImpl: async (_input, init) => {
				calls.push({ headers: (init?.headers ?? {}) as Record<string, string> });
				return jsonResponse({ data: [] });
			}
		});
		await instance.listModels();
		expect(calls[0].headers['X-Title']).toBe('BitOS Meme Studio');
		expect(calls[0].headers.Authorization).toBe('Bearer sk-or-x');
	});
});
