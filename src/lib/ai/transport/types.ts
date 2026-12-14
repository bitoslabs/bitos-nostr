/**
 * Studio AI transport types — the small, provider-agnostic contract the chat
 * panel and session store depend on.
 *
 * Two backends implement it: the built-in Bitdigo AI service (custom SSE
 * envelope, Nostr auth, credits) and — in the next phase — any
 * OpenAI-compatible endpoint the creator supplies a key for.
 */

export type AiProviderId = 'bdgo' | 'openai' | 'deepseek' | 'openrouter' | 'custom';

/** Logical routing tier understood by the built-in service. */
export type AiTier = 'fast' | 'balanced' | 'reasoning' | 'vision';

/** The service only accepts these three response languages. */
export type AiLang = 'lo' | 'th' | 'en';

export interface AiTextPart {
	type: 'text';
	text: string;
}

export interface AiImagePart {
	type: 'image';
	imageUrl: string;
	mimeType?: string;
}

export type AiContentPart = AiTextPart | AiImagePart;

export interface AiToolCall {
	id: string;
	name: string;
	/** JSON string — the service and OpenAI both send arguments as text. */
	arguments: string;
}

export interface AiChatMessage {
	role: 'user' | 'assistant' | 'tool';
	content: string | AiContentPart[];
	toolCallId?: string;
	name?: string;
	toolCalls?: AiToolCall[];
}

export interface AiToolDefinition {
	name: string;
	description: string;
	parameters: Record<string, unknown>;
}

export interface AiChatRequest {
	messages: AiChatMessage[];
	model?: string;
	tier?: AiTier;
	lang: AiLang;
	temperature?: number;
	/** Built-in service: never persist prompts/answers when true. */
	zeroRetention?: boolean;
	tools?: AiToolDefinition[];
	toolNames?: string[];
	context?: string;
	sessionId?: string;
	saveSession?: boolean;
}

export type AiStreamEvent =
	| { type: 'delta'; text: string }
	| { type: 'tool_call'; call: AiToolCall }
	| {
			type: 'usage';
			costUnits: string;
			balanceUnits: string;
			model: string;
			provider: string;
			freeTier: boolean;
			promptTokens: number;
			completionTokens: number;
	  }
	| { type: 'done' }
	| { type: 'error'; code: string; message: string };

export interface AiModelInfo {
	key: string;
	id: string;
	provider: string;
	label: string;
	capabilities: string[];
	inputUnitsPer1k: string;
	outputUnitsPer1k: string;
	maxOutputTokens: number;
}

export interface AiFreeTier {
	limit: number;
	used: number;
	remaining: number;
	resetsAt: string;
}

export interface AiBalanceInfo {
	balanceUnits: string;
	scope: 'personal' | 'workspace';
	freeTier: AiFreeTier;
}

export interface AiProviderAdapter {
	readonly id: AiProviderId;
	listModels(): Promise<AiModelInfo[]>;
	chat(request: AiChatRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent>;
	/** Built-in only — BYO providers are billed by their own vendor. */
	balance?(): Promise<AiBalanceInfo>;
	/** Speech-to-text; only called with the creator's audio scope enabled. */
	transcribe?(request: AiTranscribeRequest): Promise<AiTranscribeResult>;
}

export interface AiTranscribeRequest {
	/** Raw base64 (no `data:` prefix), as the service expects. */
	audioBase64: string;
	mimeType: string;
	fileName: string;
	lang?: AiLang;
}

export interface AiTranscribeResult {
	text: string;
}

// ---------------------------------------------------------------------------
// Prepaid credits (built-in service only, per docs/payments.md)
// ---------------------------------------------------------------------------

export type AiCurrency = 'SAT' | 'LAK' | 'THB';

export interface AiCreditPack {
	id: string;
	label: string;
	/** Decimal strings — never parse money into floats. */
	credits: string;
	prices: Record<AiCurrency, string>;
}

export interface AiPaymentMethods {
	rails: string[];
	lightning?: { enabled: boolean; provider: string; currency: string };
	/** `schemes` values are null when a currency has no QR scheme configured. */
	bankQr?: { enabled: boolean; currencies: string[]; schemes: Record<string, string | null> };
}

export interface AiPacksResponse {
	packs: AiCreditPack[];
	paymentMethods: AiPaymentMethods;
	fx?: {
		source: string;
		updatedAt: string;
		btcPriceMinor: Record<'LAK' | 'THB', string>;
	};
}

export type AiOrderStatus = 'pending' | 'paid' | 'expired' | 'failed' | 'manual_review';

export interface AiOrder {
	id: string;
	rail: string;
	provider: string;
	currency: string;
	amountMinor: string;
	creditsToGrant: string;
	externalRef?: string | null;
	qrOrInvoice?: string | null;
	status: AiOrderStatus;
	paidAt?: string | null;
	expiresAt?: string | null;
	createdAt?: string | null;
}

export interface AiTopUpResult {
	order: AiOrder;
	/** Lightning bolt11, when the rail is lightning. */
	invoice?: string;
	/** EMVCo payload, when the rail is bank_qr. */
	qrString?: string;
	provider: string;
}

export interface AiSlipResult {
	status: AiOrderStatus | string;
	autoApproved: boolean;
	verification?: unknown;
}

/** Admin-authored credit gift (see bdgo-ai-service docs/payments.md). */
export interface AiGift {
	id: string;
	audience: 'all' | 'app' | 'users';
	appId: string | null;
	title: string;
	message: string | null;
	amountUnits: string;
	maxClaims: number | null;
	claimedCount: number;
	remainingClaims: number | null;
	startsAt: string;
	expiresAt: string | null;
	status: 'active' | 'revoked';
	createdAt: string;
	claimable?: boolean;
}

export interface AiGiftClaim {
	id: string;
	giftId: string;
	amountUnits: string;
	ledgerId: string | null;
	claimedAt: string;
	gift?: AiGift;
}

export interface AiGiftsResponse {
	gifts: AiGift[];
	claimed: AiGiftClaim[];
}

export interface AiGiftClaimResult {
	gift: AiGift;
	claim: AiGiftClaim;
	/** False when the service returned an existing receipt (retry). */
	applied: boolean;
	balanceUnits: string;
	scope: 'personal' | 'workspace';
}

/** Billing surface implemented by the built-in (and mock) adapter. */
export interface AiBillingAdapter {
	packs(): Promise<AiPacksResponse>;
	topUpLightning(request: {
		packId?: string;
		amountSats?: number;
		idempotencyKey?: string;
	}): Promise<AiTopUpResult>;
	topUpBankQr(request: {
		currency: 'LAK' | 'THB';
		packId?: string;
		amountMinor?: number;
		idempotencyKey?: string;
	}): Promise<AiTopUpResult>;
	order(id: string): Promise<AiOrder>;
	submitSlip(id: string, imageDataUrl: string): Promise<AiSlipResult>;
	gifts(): Promise<AiGiftsResponse>;
	claimGift(id: string): Promise<AiGiftClaimResult>;
}

/** Error carrying the service's machine-readable code (`payment_required`, …). */
export class AiError extends Error {
	readonly code: string;
	readonly status: number;

	constructor(code: string, message: string, status = 0) {
		super(message);
		this.name = 'AiError';
		this.code = code;
		this.status = status;
	}
}
