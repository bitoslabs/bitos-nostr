/**
 * Built-in Bitdigo Commercial Gateway adapter.
 *
 * Chat and model discovery use the gateway's OpenAI-compatible surface
 * (`POST /v1/chat/completions`, `GET /v1/models`) so client-side tools,
 * streaming, and plan-filtered models all work through the new platform.
 * Credits come from `/v1/credits/balance`; gift/legacy billing helpers keep
 * working during the `ai.bitdigo.com` migration.
 */
import { unwrapGatewayEnvelope, type BdgoAuth } from '../auth';
import { toOpenAiMessages, toOpenAiTools, withAppendedContext } from './openai-format';
import { readSse } from './sse';
import {
	AiError,
	type AiBalanceInfo,
	type AiBillingAdapter,
	type AiChatRequest,
	type AiGift,
	type AiGiftClaim,
	type AiGiftClaimResult,
	type AiGiftsResponse,
	type AiModelInfo,
	type AiOrder,
	type AiPacksResponse,
	type AiProviderAdapter,
	type AiSlipResult,
	type AiStreamEvent,
	type AiToolCall,
	type AiTopUpResult,
	type AiTranscribeRequest,
	type AiTranscribeResult
} from './types';

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface BdgoAdapterOptions {
	auth: BdgoAuth;
	baseUrl: string;
	fetchImpl?: Fetcher;
	/** Injected for deterministic tests. */
	requestId?: () => string;
}

interface OpenAiToolCallDelta {
	index: number;
	id?: string;
	function?: { name?: string; arguments?: string };
}

interface OpenAiChunk {
	model?: string;
	choices?: Array<{
		delta?: { content?: string | null; tool_calls?: OpenAiToolCallDelta[] };
		message?: {
			content?: string | null;
			tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
		};
		finish_reason?: string | null;
	}>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		total_tokens?: number;
	} | null;
	error?: { code?: string | null; message?: string; type?: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function defaultModelForTier(tier: AiChatRequest['tier']): string {
	return tier === 'reasoning' ? 'bitos-reasoning' : 'bitos-fast';
}

function defaultFreeTier(): AiBalanceInfo['freeTier'] {
	return { limit: 0, used: 0, remaining: 0, resetsAt: new Date(0).toISOString() };
}

function toGift(raw: Record<string, unknown>): AiGift {
	const targetType = typeof raw.targetType === 'string' ? raw.targetType : 'all';
	const audience = targetType === 'app' ? 'app' : targetType === 'users' ? 'users' : 'all';
	const maxClaims = typeof raw.maxClaims === 'number' ? raw.maxClaims : null;
	const claimedCount = Number(raw.claimsCount ?? 0);
	return {
		id: String(raw.id ?? ''),
		audience,
		appId: typeof raw.targetAppId === 'string' ? raw.targetAppId : null,
		title: String(raw.title ?? 'Gift'),
		message: typeof raw.description === 'string' ? raw.description : null,
		amountUnits: String(raw.credits ?? raw.amountUnits ?? '0'),
		maxClaims,
		claimedCount,
		remainingClaims: maxClaims === null ? null : Math.max(0, maxClaims - claimedCount),
		startsAt: String(raw.startsAt ?? new Date(0).toISOString()),
		expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : null,
		status: raw.revokedAt ? 'revoked' : 'active',
		createdAt: String(raw.createdAt ?? new Date(0).toISOString()),
		...(raw.claimable === true ? { claimable: true } : {})
	};
}

function toGiftClaim(raw: Record<string, unknown>, giftRaw?: unknown): AiGiftClaim {
	const gift = isRecord(giftRaw) ? toGift(giftRaw) : undefined;
	return {
		id: String(raw.id ?? ''),
		giftId: String(raw.giftId ?? ''),
		amountUnits: String(raw.credits ?? raw.amountUnits ?? gift?.amountUnits ?? '0'),
		ledgerId:
			typeof raw.creditGrantId === 'string'
				? raw.creditGrantId
				: typeof raw.ledgerId === 'string'
					? raw.ledgerId
					: null,
		claimedAt: String(raw.claimedAt ?? new Date(0).toISOString()),
		...(gift ? { gift } : {})
	};
}

export class BdgoAdapter implements AiProviderAdapter, AiBillingAdapter {
	readonly id = 'bdgo' as const;

	private readonly auth: BdgoAuth;
	private readonly baseUrl: string;
	private readonly fetchImpl: Fetcher;
	private readonly newRequestId: () => string;

	constructor(options: BdgoAdapterOptions) {
		this.auth = options.auth;
		this.baseUrl = options.baseUrl.replace(/\/+$/, '');
		this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
		this.newRequestId = options.requestId ?? (() => crypto.randomUUID());
	}

	async listModels(): Promise<AiModelInfo[]> {
		const response = await this.authorized('/v1/models', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const payload = unwrapGatewayEnvelope<unknown>(await response.json());
		if (isRecord(payload) && Array.isArray(payload.models)) {
			return payload.models as AiModelInfo[];
		}
		if (!isRecord(payload) || !Array.isArray(payload.data)) return [];
		return payload.data.filter(isRecord).flatMap((entry) => {
			if (typeof entry.id !== 'string' || !entry.id) return [];
			return [
				{
					key: entry.id,
					id: entry.id,
					provider:
						typeof entry.provider === 'string'
							? entry.provider
							: typeof entry.owned_by === 'string'
								? entry.owned_by
								: 'bitos',
					label: typeof entry.label === 'string' ? entry.label : entry.id,
					capabilities: ['chat', 'tools'],
					inputUnitsPer1k: '0',
					outputUnitsPer1k: '0',
					maxOutputTokens: typeof entry.max_output_tokens === 'number' ? entry.max_output_tokens : 0
				}
			];
		});
	}

	async balance(): Promise<AiBalanceInfo> {
		let response = await this.authorized('/v1/credits/balance', { method: 'GET' });
		if (response.status === 404) {
			response = await this.authorized('/v1/billing/balance', { method: 'GET' });
		}
		if (!response.ok) throw await toAiError(response);
		const payload = unwrapGatewayEnvelope<unknown>(await response.json());
		if (!isRecord(payload)) {
			throw new AiError('internal_error', 'Balance response was malformed', 502);
		}
		if (typeof payload.balanceUnits === 'string') {
			const freeTier = isRecord(payload.freeTier)
				? (payload.freeTier as unknown as AiBalanceInfo['freeTier'])
				: defaultFreeTier();
			return {
				balanceUnits: payload.balanceUnits,
				scope: payload.scope === 'workspace' ? 'workspace' : 'personal',
				freeTier
			};
		}
		if (typeof payload.available === 'number') {
			return {
				balanceUnits: String(payload.available),
				scope: 'personal',
				freeTier: defaultFreeTier()
			};
		}
		throw new AiError('internal_error', 'Balance response was malformed', 502);
	}

	async packs(): Promise<AiPacksResponse> {
		const response = await this.authorized('/v1/billing/packs', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const payload = unwrapGatewayEnvelope<unknown>(await response.json());
		if (isRecord(payload) && Array.isArray(payload.packs)) {
			return {
				packs: payload.packs as AiPacksResponse['packs'],
				paymentMethods: (payload.paymentMethods as AiPacksResponse['paymentMethods']) ?? {
					rails: []
				},
				...(payload.fx ? { fx: payload.fx as AiPacksResponse['fx'] } : {})
			};
		}
		throw new AiError(
			'provider_unavailable',
			'Credit top-ups are not available on this gateway build yet.',
			501
		);
	}

	async topUpLightning(request: {
		packId?: string;
		amountSats?: number;
		idempotencyKey?: string;
	}): Promise<AiTopUpResult> {
		const response = await this.authorized('/v1/billing/topup/lightning', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : {})
			},
			body: JSON.stringify({
				...(request.packId ? { packId: request.packId } : {}),
				...(request.amountSats ? { amountSats: request.amountSats } : {})
			})
		});
		if (!response.ok) throw await toAiError(response);
		return (await response.json()) as AiTopUpResult;
	}

	async topUpBankQr(request: {
		currency: 'LAK' | 'THB';
		packId?: string;
		amountMinor?: number;
		idempotencyKey?: string;
	}): Promise<AiTopUpResult> {
		const response = await this.authorized('/v1/billing/topup/bank-qr', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : {})
			},
			body: JSON.stringify({
				currency: request.currency,
				...(request.packId ? { packId: request.packId } : {}),
				...(request.amountMinor ? { amountMinor: request.amountMinor } : {})
			})
		});
		if (!response.ok) throw await toAiError(response);
		return (await response.json()) as AiTopUpResult;
	}

	async order(id: string): Promise<AiOrder> {
		const response = await this.authorized(`/v1/billing/orders/${encodeURIComponent(id)}`, {
			method: 'GET'
		});
		if (!response.ok) throw await toAiError(response);
		const body = unwrapGatewayEnvelope<unknown>(await response.json());
		if (!isRecord(body) || !body.order) {
			throw new AiError('internal_error', 'Order response was malformed', 502);
		}
		return body.order as AiOrder;
	}

	async submitSlip(id: string, imageDataUrl: string): Promise<AiSlipResult> {
		const response = await this.authorized(`/v1/billing/orders/${encodeURIComponent(id)}/slip`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ imageDataUrl })
		});
		if (!response.ok) throw await toAiError(response);
		return (await response.json()) as AiSlipResult;
	}

	async gifts(): Promise<AiGiftsResponse> {
		const response = await this.authorized('/v1/billing/gifts', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const payload = unwrapGatewayEnvelope<unknown>(await response.json());
		if (!isRecord(payload) || !Array.isArray(payload.gifts)) {
			throw new AiError('internal_error', 'Gifts response was malformed', 502);
		}
		const rawGifts = payload.gifts.filter(isRecord);
		const isLegacy = rawGifts.some((gift) => typeof gift.audience === 'string');
		if (isLegacy) {
			return {
				gifts: rawGifts as unknown as AiGift[],
				claimed: Array.isArray(payload.claimed) ? (payload.claimed as unknown as AiGiftClaim[]) : []
			};
		}
		const claimed = Array.isArray(payload.claimed)
			? payload.claimed.filter(isRecord).flatMap((entry) => {
					if (!isRecord(entry.claim)) return [];
					return [toGiftClaim(entry.claim, entry.gift)];
				})
			: [];
		return { gifts: rawGifts.map(toGift), claimed };
	}

	async claimGift(id: string): Promise<AiGiftClaimResult> {
		const response = await this.authorized(`/v1/billing/gifts/${encodeURIComponent(id)}/claim`, {
			method: 'POST'
		});
		if (!response.ok) throw await toAiError(response);
		const payload = unwrapGatewayEnvelope<unknown>(await response.json());
		if (!isRecord(payload) || !isRecord(payload.gift) || !isRecord(payload.claim)) {
			throw new AiError('internal_error', 'Gift claim response was malformed', 502);
		}
		const gift = toGift(payload.gift);
		const claim = toGiftClaim(payload.claim, payload.gift);
		let balanceUnits = typeof payload.balanceUnits === 'string' ? payload.balanceUnits : '';
		if (!balanceUnits) {
			const balance = await this.balance().catch(() => null);
			balanceUnits = balance?.balanceUnits ?? '';
		}
		return {
			gift,
			claim,
			applied: payload.applied !== false,
			balanceUnits,
			scope: payload.scope === 'workspace' ? 'workspace' : 'personal'
		};
	}

	async transcribe(request: AiTranscribeRequest): Promise<AiTranscribeResult> {
		const response = await this.authorized('/v1/ai/transcribe', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Request-Id': this.newRequestId() },
			body: JSON.stringify({
				audioBase64: request.audioBase64,
				mimeType: request.mimeType,
				fileName: request.fileName,
				...(request.lang ? { lang: request.lang } : {})
			})
		});
		if (!response.ok) throw await toAiError(response);
		const body = unwrapGatewayEnvelope<unknown>(await response.json());
		return { text: isRecord(body) && typeof body.text === 'string' ? body.text : '' };
	}

	async *chat(request: AiChatRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
		const response = await this.sendChat(request, signal);
		if (!response.body) {
			throw new AiError('provider_error', 'The AI service returned an empty stream', 502);
		}
		const contentType = response.headers.get('content-type') ?? '';
		if (contentType.includes('application/json')) {
			yield* parseJsonCompletion(await response.json(), request, response);
			return;
		}

		const pending = new Map<number, AiToolCall>();
		let usage: OpenAiChunk['usage'] = null;
		let model = request.model || defaultModelForTier(request.tier);

		for await (const frame of readSse(response.body, signal)) {
			if (signal.aborted) return;
			if (frame.data.trim() === '[DONE]') break;
			const chunk = safeJson<OpenAiChunk>(frame.data);
			if (!chunk) continue;
			if (chunk.error) {
				yield {
					type: 'error',
					code: chunk.error.code ?? 'provider_error',
					message: chunk.error.message ?? 'The AI service reported an error'
				};
				return;
			}
			if (chunk.model) model = chunk.model;
			const delta = chunk.choices?.[0]?.delta;
			if (delta?.content) yield { type: 'delta', text: delta.content };
			for (const call of delta?.tool_calls ?? []) {
				const existing = pending.get(call.index) ?? { id: '', name: '', arguments: '' };
				pending.set(call.index, {
					id: call.id || existing.id,
					name: existing.name || call.function?.name || '',
					arguments: existing.arguments + (call.function?.arguments ?? '')
				});
			}
			if (chunk.usage) usage = chunk.usage;
		}

		for (const [index, call] of [...pending.entries()].sort((a, b) => a[0] - b[0])) {
			if (!call.id) call.id = `call-${index}`;
			if (call.name) yield { type: 'tool_call', call };
		}
		yield* usageEvent(usage, response, { model, provider: 'bitos' });
		yield { type: 'done' };
	}

	private async sendChat(request: AiChatRequest, signal: AbortSignal): Promise<Response> {
		const tools = toOpenAiTools(request.tools);
		const messages = withAppendedContext(toOpenAiMessages(request.messages), request.context);
		const response = await this.authorized('/v1/chat/completions', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'text/event-stream',
				'X-Request-Id': this.newRequestId()
			},
			body: JSON.stringify({
				model: request.model || defaultModelForTier(request.tier),
				messages,
				stream: true,
				stream_options: { include_usage: true },
				...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
				...(tools?.length ? { tools, tool_choice: 'auto' } : {})
			}),
			signal
		});
		if (!response.ok) throw await toAiError(response);
		return response;
	}

	/** Fetch with a bearer token; a 401 forces one token refresh and retry. */
	private async authorized(path: string, init: RequestInit): Promise<Response> {
		const url = `${this.baseUrl}${path}`;
		let token = await this.auth.token();
		let response = await this.fetchImpl(url, withAuth(init, token));

		if (response.status === 401) {
			token = await this.auth.token(true);
			response = await this.fetchImpl(url, withAuth(init, token));
		}
		return response;
	}
}

function* parseJsonCompletion(
	payload: unknown,
	request: AiChatRequest,
	response: Response
): Generator<AiStreamEvent, void, unknown> {
	const body = unwrapGatewayEnvelope<unknown>(payload);
	if (!isRecord(body)) {
		yield { type: 'error', code: 'provider_error', message: 'Malformed AI response' };
		return;
	}
	if (isRecord(body.error)) {
		yield {
			type: 'error',
			code: typeof body.error.code === 'string' ? body.error.code : 'provider_error',
			message:
				typeof body.error.message === 'string'
					? body.error.message
					: 'The AI service reported an error'
		};
		return;
	}
	const choice = Array.isArray(body.choices) && isRecord(body.choices[0]) ? body.choices[0] : null;
	const message = choice && isRecord(choice.message) ? choice.message : null;
	if (message && typeof message.content === 'string' && message.content) {
		yield { type: 'delta', text: message.content };
	}
	const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
	for (const raw of calls) {
		if (!isRecord(raw) || !isRecord(raw.function)) continue;
		const id = typeof raw.id === 'string' ? raw.id : `call-${calls.indexOf(raw)}`;
		const name = raw.function.name;
		if (typeof name !== 'string' || !name) continue;
		yield {
			type: 'tool_call',
			call: {
				id,
				name,
				arguments: typeof raw.function.arguments === 'string' ? raw.function.arguments : '{}'
			}
		};
	}
	yield* usageEvent(isRecord(body.usage) ? (body.usage as OpenAiChunk['usage']) : null, response, {
		model:
			typeof body.model === 'string'
				? body.model
				: request.model || defaultModelForTier(request.tier),
		provider: 'bitos'
	});
	yield { type: 'done' };
}

function* usageEvent(
	usage: OpenAiChunk['usage'],
	response: Response,
	meta: { model: string; provider: string }
): Generator<AiStreamEvent, void, unknown> {
	if (!usage) return;
	yield {
		type: 'usage',
		costUnits: response.headers.get('x-credits-used') ?? '0',
		balanceUnits: '',
		model: meta.model,
		provider: meta.provider,
		freeTier: false,
		promptTokens: usage.prompt_tokens ?? 0,
		completionTokens: usage.completion_tokens ?? 0
	};
}

function withAuth(init: RequestInit, token: string): RequestInit {
	return {
		...init,
		headers: {
			...(init.headers as Record<string, string> | undefined),
			Authorization: `Bearer ${token}`
		}
	};
}

function safeJson<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

async function toAiError(response: Response): Promise<AiError> {
	let rawCode: string | undefined;
	let message =
		response.status === 402
			? 'Not enough credits for this request'
			: response.status === 401
				? 'AI sign-in is required'
				: response.status === 429
					? 'AI rate limit exceeded'
					: `AI request failed (${response.status})`;
	try {
		const body = (await response.json()) as {
			error?: { code?: string | null; message?: string };
		};
		if (body.error?.code) rawCode = body.error.code;
		if (body.error?.message) message = body.error.message;
	} catch {
		/* non-JSON error body — keep the status-derived defaults */
	}

	const code = String(rawCode ?? '').toLowerCase();
	if (response.status === 402 || code === 'insufficient_credits' || code === 'payment_required') {
		return new AiError('payment_required', message, 402);
	}
	if (response.status === 401 || code.startsWith('auth_')) {
		return new AiError('auth_error', message, response.status);
	}
	if (response.status === 429 || code === 'rate_limited') {
		return new AiError('rate_limited', message, 429);
	}
	return new AiError(rawCode ?? 'provider_error', message, response.status);
}
