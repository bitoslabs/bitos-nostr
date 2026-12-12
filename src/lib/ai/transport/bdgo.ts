/**
 * Built-in Bitdigo AI adapter (`POST /v1/ai/chat`, SSE).
 *
 * Contract notes that are easy to get wrong:
 *  - the JWT carries the app id, so `X-App-Id` is not sent on this path;
 *  - `X-Request-Id` is for log correlation only; the service generates its own
 *    billing idempotency key, so reusing a request id must not affect charges;
 *  - `tool_call.arguments` arrives as a JSON *string*;
 *  - `usage.freeTier` is a boolean here (an object in `/v1/billing/balance`).
 */
import { readSse } from './sse';
import {
	AiError,
	type AiBalanceInfo,
	type AiBillingAdapter,
	type AiChatRequest,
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
import type { BdgoAuth } from '../auth';

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface BdgoAdapterOptions {
	auth: BdgoAuth;
	baseUrl: string;
	fetchImpl?: Fetcher;
	/** Injected for deterministic tests. */
	requestId?: () => string;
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
		const response = await this.authorized('/v1/ai/models', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const body = (await response.json()) as { models?: AiModelInfo[] };
		return Array.isArray(body.models) ? body.models : [];
	}

	async balance(): Promise<AiBalanceInfo> {
		const response = await this.authorized('/v1/billing/balance', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const body = (await response.json()) as Partial<AiBalanceInfo>;
		if (typeof body.balanceUnits !== 'string') {
			throw new AiError('internal_error', 'Balance response was malformed', 502);
		}
		return {
			balanceUnits: body.balanceUnits,
			scope: body.scope === 'workspace' ? 'workspace' : 'personal',
			freeTier: body.freeTier ?? {
				limit: 0,
				used: 0,
				remaining: 0,
				resetsAt: new Date(0).toISOString()
			}
		};
	}

	async packs(): Promise<AiPacksResponse> {
		const response = await this.authorized('/v1/billing/packs', { method: 'GET' });
		if (!response.ok) throw await toAiError(response);
		const body = (await response.json()) as Partial<AiPacksResponse>;
		if (!Array.isArray(body.packs)) {
			throw new AiError('internal_error', 'Packs response was malformed', 502);
		}
		return {
			packs: body.packs,
			paymentMethods: body.paymentMethods ?? { rails: [] },
			...(body.fx ? { fx: body.fx } : {})
		};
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
		const body = (await response.json()) as { order?: AiOrder };
		if (!body.order) throw new AiError('internal_error', 'Order response was malformed', 502);
		return body.order;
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
		const body = (await response.json()) as Partial<AiGiftsResponse>;
		if (!Array.isArray(body.gifts)) {
			throw new AiError('internal_error', 'Gifts response was malformed', 502);
		}
		return {
			gifts: body.gifts,
			claimed: Array.isArray(body.claimed) ? body.claimed : []
		};
	}

	async claimGift(id: string): Promise<AiGiftClaimResult> {
		const response = await this.authorized(`/v1/billing/gifts/${encodeURIComponent(id)}/claim`, {
			method: 'POST'
		});
		if (!response.ok) throw await toAiError(response);
		const body = (await response.json()) as Partial<AiGiftClaimResult>;
		if (!body.gift || !body.claim || typeof body.balanceUnits !== 'string') {
			throw new AiError('internal_error', 'Gift claim response was malformed', 502);
		}
		return body as AiGiftClaimResult;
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
		const body = (await response.json()) as { text?: string };
		return { text: typeof body.text === 'string' ? body.text : '' };
	}

	async *chat(request: AiChatRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
		const response = await this.sendChat(request, signal);
		if (!response.body) {
			throw new AiError('provider_error', 'The AI service returned an empty stream', 502);
		}

		for await (const frame of readSse(response.body, signal)) {
			if (signal.aborted) return;
			switch (frame.event) {
				case 'delta': {
					const data = safeJson<{ text?: string }>(frame.data);
					if (data?.text) yield { type: 'delta', text: data.text };
					break;
				}
				case 'tool_call': {
					const call = safeJson<AiToolCall>(frame.data);
					if (call?.id && call.name) yield { type: 'tool_call', call };
					break;
				}
				case 'usage': {
					const data = safeJson<{
						costUnits?: string;
						balanceUnits?: string;
						model?: string;
						provider?: string;
						freeTier?: boolean;
						promptTokens?: number;
						completionTokens?: number;
					}>(frame.data);
					if (!data) break;
					yield {
						type: 'usage',
						costUnits: String(data.costUnits ?? '0'),
						balanceUnits: String(data.balanceUnits ?? '0'),
						model: data.model ?? '',
						provider: data.provider ?? '',
						freeTier: data.freeTier === true,
						promptTokens: Number(data.promptTokens ?? 0),
						completionTokens: Number(data.completionTokens ?? 0)
					};
					break;
				}
				case 'error': {
					const data = safeJson<{ code?: string; message?: string }>(frame.data);
					yield {
						type: 'error',
						code: data?.code ?? 'provider_error',
						message: data?.message ?? 'The AI service reported an error'
					};
					return;
				}
				case 'done':
					yield { type: 'done' };
					return;
				case 'session':
					break; // saved sessions are opt-in and unused by the studio
				default:
					break;
			}
		}
	}

	private async sendChat(request: AiChatRequest, signal: AbortSignal): Promise<Response> {
		const body = JSON.stringify({
			...request,
			// The studio never wants its project prompts retained server-side.
			zeroRetention: request.zeroRetention ?? true
		});
		const response = await this.authorized('/v1/ai/chat', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'text/event-stream',
				'X-Request-Id': this.newRequestId()
			},
			body,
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
	let code = response.status === 402 ? 'payment_required' : 'provider_error';
	let message =
		response.status === 402
			? 'Not enough credits for this request'
			: `AI request failed (${response.status})`;
	try {
		const body = (await response.json()) as {
			error?: { code?: string; message?: string };
		};
		if (body.error?.code) code = body.error.code;
		if (body.error?.message) message = body.error.message;
	} catch {
		/* non-JSON error body — keep the status-derived defaults */
	}
	return new AiError(code, message, response.status);
}
