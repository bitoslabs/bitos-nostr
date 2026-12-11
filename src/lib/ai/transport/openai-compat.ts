/**
 * OpenAI-compatible adapter: OpenAI, DeepSeek, OpenRouter and any custom
 * `/chat/completions` endpoint.
 *
 * BYO providers have no credits and no server-side retention policy — the
 * creator's own key is billed by that vendor. Tool calls use the same
 * client-side loop as the built-in adapter, so approval cards work unchanged.
 */
import { readSse } from './sse';
import {
	AiError,
	type AiChatMessage,
	type AiChatRequest,
	type AiContentPart,
	type AiModelInfo,
	type AiProviderAdapter,
	type AiStreamEvent,
	type AiToolCall
} from './types';

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface OpenAiCompatOptions {
	id: 'openai' | 'deepseek' | 'openrouter' | 'custom';
	baseUrl: string;
	apiKey: () => string | null;
	model: () => string;
	/** `stream_options.include_usage` — supported by the big three, not custom. */
	supportsUsage?: boolean;
	extraHeaders?: () => Record<string, string>;
	fetchImpl?: Fetcher;
}

interface OpenAiToolCallDelta {
	index: number;
	id?: string;
	function?: { name?: string; arguments?: string };
}

interface OpenAiChunk {
	choices?: Array<{
		delta?: { content?: string | null; tool_calls?: OpenAiToolCallDelta[] };
		finish_reason?: string | null;
	}>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		total_tokens?: number;
	} | null;
}

function textOf(content: string | AiContentPart[]): string {
	if (typeof content === 'string') return content;
	return content
		.filter((part) => part.type === 'text')
		.map((part) => part.text)
		.join('\n');
}

function toOpenAiMessages(messages: AiChatMessage[]) {
	return messages.map((message) => {
		if (message.role === 'tool') {
			return {
				role: 'tool',
				tool_call_id: message.toolCallId ?? '',
				content: textOf(message.content)
			};
		}
		if (message.role === 'assistant') {
			const toolCalls = message.toolCalls?.map((call) => ({
				id: call.id,
				type: 'function' as const,
				function: { name: call.name, arguments: call.arguments }
			}));
			return {
				role: 'assistant',
				content: textOf(message.content) || null,
				...(toolCalls?.length ? { tool_calls: toolCalls } : {})
			};
		}
		const content =
			typeof message.content === 'string'
				? message.content
				: message.content.map((part) =>
						part.type === 'text'
							? { type: 'text', text: part.text }
							: { type: 'image_url', image_url: { url: part.imageUrl } }
					);
		return { role: 'user', content };
	});
}

export class OpenAiCompatAdapter implements AiProviderAdapter {
	readonly id: OpenAiCompatOptions['id'];

	private readonly baseUrl: string;
	private readonly apiKey: () => string | null;
	private readonly model: () => string;
	private readonly supportsUsage: boolean;
	private readonly extraHeaders: () => Record<string, string>;
	private readonly fetchImpl: Fetcher;

	constructor(options: OpenAiCompatOptions) {
		this.id = options.id;
		this.baseUrl = options.baseUrl.replace(/\/+$/, '');
		this.apiKey = options.apiKey;
		this.model = options.model;
		this.supportsUsage = options.supportsUsage ?? true;
		this.extraHeaders = options.extraHeaders ?? (() => ({}));
		this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
	}

	async listModels(): Promise<AiModelInfo[]> {
		const response = await this.request('/models', { method: 'GET' });
		if (!response.ok) throw await toAiError(this.id, response);
		const body = (await response.json()) as { data?: Array<{ id?: string }> };
		return (body.data ?? [])
			.filter((item): item is { id: string } => typeof item?.id === 'string')
			.slice(0, 80)
			.map((item) => ({
				key: `${this.id}:${item.id}`,
				id: item.id,
				provider: this.id,
				label: item.id,
				capabilities: ['chat'],
				inputUnitsPer1k: '0',
				outputUnitsPer1k: '0',
				maxOutputTokens: 0
			}));
	}

	async *chat(request: AiChatRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
		if (!this.apiKey()) {
			throw new AiError('auth_error', 'Add your API key in Settings → Studio AI.', 401);
		}
		const tools = request.tools?.map((tool) => ({
			type: 'function' as const,
			function: { name: tool.name, description: tool.description, parameters: tool.parameters }
		}));

		const response = await this.request('/chat/completions', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
			body: JSON.stringify({
				model: request.model || this.model(),
				messages: toOpenAiMessages(request.messages),
				stream: true,
				...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
				...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
				...(this.supportsUsage ? { stream_options: { include_usage: true } } : {})
			}),
			signal
		});
		if (!response.ok) throw await toAiError(this.id, response);
		if (!response.body) {
			throw new AiError('provider_error', 'The provider returned an empty stream', 502);
		}

		const pending = new Map<number, AiToolCall>();
		for await (const frame of readSse(response.body, signal)) {
			if (signal.aborted) return;
			if (frame.data === '[DONE]') break;
			const chunk = safeJson<OpenAiChunk>(frame.data);
			if (!chunk) continue;
			const choice = chunk.choices?.[0];
			const delta = choice?.delta;
			if (delta?.content) yield { type: 'delta', text: delta.content };
			for (const call of delta?.tool_calls ?? []) {
				const existing = pending.get(call.index) ?? { id: '', name: '', arguments: '' };
				pending.set(call.index, {
					id: call.id || existing.id,
					name: call.function?.name || existing.name,
					arguments: existing.arguments + (call.function?.arguments ?? '')
				});
			}
			if (chunk.usage) {
				yield {
					type: 'usage',
					costUnits: '0',
					balanceUnits: '0',
					model: request.model || this.model(),
					provider: this.id,
					freeTier: false,
					promptTokens: chunk.usage.prompt_tokens ?? 0,
					completionTokens: chunk.usage.completion_tokens ?? 0
				};
			}
		}

		for (const [index, call] of [...pending.entries()].sort((a, b) => a[0] - b[0])) {
			if (!call.id) call.id = `call-${index}`;
			if (call.name) yield { type: 'tool_call', call };
		}
		yield { type: 'done' };
	}

	private async request(path: string, init: RequestInit): Promise<Response> {
		const key = this.apiKey();
		return this.fetchImpl(`${this.baseUrl}${path}`, {
			...init,
			headers: {
				...(init.headers as Record<string, string> | undefined),
				...(key ? { Authorization: `Bearer ${key}` } : {}),
				...this.extraHeaders()
			}
		});
	}
}

function safeJson<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

const PROVIDER_LABEL: Record<string, string> = {
	openai: 'OpenAI',
	deepseek: 'DeepSeek',
	openrouter: 'OpenRouter',
	custom: 'your provider'
};

async function toAiError(provider: string, response: Response): Promise<AiError> {
	const label = PROVIDER_LABEL[provider] ?? 'your provider';
	let message = `${label} request failed (${response.status})`;
	try {
		const body = (await response.json()) as {
			error?: { message?: string; code?: string };
		};
		if (body.error?.message) message = body.error.message;
	} catch {
		/* non-JSON error body */
	}
	if (response.status === 401 || response.status === 403) {
		return new AiError('auth_error', `${label} rejected the key. ${message}`, response.status);
	}
	if (response.status === 402) {
		return new AiError('payment_required', `${label}: ${message}`, response.status);
	}
	if (response.status === 429) {
		return new AiError('rate_limited', `${label} is rate limiting. ${message}`, response.status);
	}
	return new AiError('provider_error', message, response.status);
}
