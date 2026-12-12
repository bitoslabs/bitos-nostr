/**
 * Scripted adapter for development and tests (`PUBLIC_AI_MOCK=1`).
 *
 * It exercises the real UI paths — tool calls, approval cards, previews — with
 * no account, no credits and no network. Never enable it in production.
 */
import type {
	AiBalanceInfo,
	AiBillingAdapter,
	AiChatRequest,
	AiGift,
	AiGiftClaimResult,
	AiGiftsResponse,
	AiOrder,
	AiPacksResponse,
	AiProviderAdapter,
	AiSlipResult,
	AiStreamEvent,
	AiToolCall,
	AiTopUpResult
} from './types';

function lastUserText(request: AiChatRequest): string {
	for (let i = request.messages.length - 1; i >= 0; i -= 1) {
		const message = request.messages[i];
		if (message.role !== 'user') continue;
		if (typeof message.content === 'string') return message.content;
		// Frames are attached as content parts — only text drives the script.
		return message.content
			.filter((part) => part.type === 'text')
			.map((part) => part.text)
			.join(' ');
	}
	return '';
}

function lastRole(request: AiChatRequest): string {
	return request.messages.at(-1)?.role ?? 'user';
}

function call(id: string, name: string, args: Record<string, unknown>): AiToolCall {
	return { id, name, arguments: JSON.stringify(args) };
}

export class MockAdapter implements AiProviderAdapter, AiBillingAdapter {
	readonly id = 'bdgo' as const;

	/** Polls an order twice, then reports it paid — enough to exercise the UI. */
	private orderPolls = new Map<string, number>();

	private readonly demoGift: AiGift = {
		id: 'mock-gift-welcome',
		audience: 'all',
		appId: null,
		title: 'Welcome gift',
		message: 'A small thank-you from the team.',
		amountUnits: '1000',
		maxClaims: null,
		claimedCount: 0,
		remainingClaims: null,
		startsAt: new Date(Date.now() - 86_400_000).toISOString(),
		expiresAt: null,
		status: 'active',
		createdAt: new Date().toISOString()
	};

	async listModels() {
		return [
			{
				key: 'mock:studio',
				id: 'studio',
				provider: 'mock',
				label: 'Mock model (dev)',
				capabilities: ['chat', 'tools'],
				inputUnitsPer1k: '0',
				outputUnitsPer1k: '0',
				maxOutputTokens: 1024
			}
		];
	}

	async balance(): Promise<AiBalanceInfo> {
		return {
			balanceUnits: '120',
			scope: 'personal',
			freeTier: {
				limit: 2,
				used: 0,
				remaining: 2,
				resetsAt: new Date(Date.now() + 3600_000).toISOString()
			}
		};
	}

	async packs(): Promise<AiPacksResponse> {
		return {
			packs: [
				{
					id: 'starter',
					label: 'Starter',
					credits: '1000',
					prices: { SAT: '1000', LAK: '2500', THB: '35' }
				},
				{
					id: 'shop',
					label: 'Shop',
					credits: '10000',
					prices: { SAT: '10000', LAK: '25000', THB: '350' }
				},
				{
					id: 'business',
					label: 'Business',
					credits: '50000',
					prices: { SAT: '50000', LAK: '125000', THB: '1750' }
				}
			],
			paymentMethods: {
				rails: ['lightning', 'bank_qr'],
				lightning: { enabled: true, provider: 'mock', currency: 'SAT' },
				bankQr: {
					enabled: true,
					currencies: ['LAK', 'THB'],
					schemes: { LAK: 'laoqr', THB: 'promptpay' }
				}
			}
		};
	}

	async topUpLightning(request: { packId?: string }): Promise<AiTopUpResult> {
		const credits =
			request.packId === 'shop' ? '10000' : request.packId === 'business' ? '50000' : '1000';
		const order = this.makeOrder('lightning', 'SAT', credits);
		this.orderPolls.set(order.id, 0);
		return { order, invoice: `lnbc${credits}n1mockinvoice`, provider: 'mock' };
	}

	async topUpBankQr(request: { currency: 'LAK' | 'THB'; packId?: string }): Promise<AiTopUpResult> {
		const credits =
			request.packId === 'shop' ? '10000' : request.packId === 'business' ? '50000' : '1000';
		const order = this.makeOrder('bank_qr', request.currency, credits);
		this.orderPolls.set(order.id, 0);
		return {
			order,
			qrString: `00020101021229${request.currency === 'LAK' ? '418' : '764'}mock${order.id.slice(0, 8)}`,
			provider: 'mock'
		};
	}

	async order(id: string): Promise<AiOrder> {
		const polls = (this.orderPolls.get(id) ?? 0) + 1;
		this.orderPolls.set(id, polls);
		const paid = polls >= 2;
		return {
			...this.makeOrder('lightning', 'SAT', '1000'),
			id,
			status: paid ? 'paid' : 'pending',
			paidAt: paid ? new Date().toISOString() : null
		};
	}

	async submitSlip(id: string): Promise<AiSlipResult> {
		this.orderPolls.set(id, 0);
		return { status: 'manual_review', autoApproved: false };
	}

	async gifts(): Promise<AiGiftsResponse> {
		return { gifts: [this.demoGift], claimed: [] };
	}

	async claimGift(id: string): Promise<AiGiftClaimResult> {
		if (id !== this.demoGift.id) {
			throw new Error('Mock gift not found');
		}
		return {
			gift: this.demoGift,
			claim: {
				id: 'mock-gift-claim',
				giftId: id,
				amountUnits: this.demoGift.amountUnits,
				ledgerId: null,
				claimedAt: new Date().toISOString()
			},
			applied: true,
			balanceUnits: '1120',
			scope: 'personal'
		};
	}

	async transcribe(): Promise<{ text: string }> {
		return {
			text: 'mock transcript: when the bug fixes itself, ship it. POV: production.'
		};
	}

	private makeOrder(rail: string, currency: string, credits: string): AiOrder {
		return {
			id: `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
			rail,
			provider: 'mock',
			currency,
			amountMinor: credits,
			creditsToGrant: credits,
			qrOrInvoice: null,
			status: 'pending',
			paidAt: null,
			expiresAt: new Date(Date.now() + 900_000).toISOString(),
			createdAt: new Date().toISOString()
		};
	}

	async *chat(request: AiChatRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
		const prompt = lastUserText(request).toLowerCase();
		const id = `mock-${Date.now().toString(36)}`;

		// Second hop: the tool result is already in history.
		if (lastRole(request) === 'tool') {
			const last = request.messages.at(-1);
			let payload: Record<string, unknown> = {};
			try {
				payload = JSON.parse(String(last?.content ?? '{}')) as Record<string, unknown>;
			} catch {
				/* non-JSON tool result — treat as success */
			}
			if (payload.error === 'audio_scope_disabled') {
				yield {
					type: 'delta',
					text: 'Audio sharing is off. Turn it on in Settings → Studio AI, then ask again.'
				};
			} else if (payload.error === 'no_audio' || payload.error === 'empty_transcript') {
				yield { type: 'delta', text: 'I could not read any speech in this clip.' };
			} else if (last?.name === 'get_post_draft') {
				// Chain into the write tool so the approval card is exercised.
				const base = typeof payload.caption === 'string' ? payload.caption.trim() : '';
				yield {
					type: 'tool_call',
					call: call(`${id}-post`, 'propose_post_caption', {
						text: base
							? ' — when the edit lands before the idea'
							: 'when the edit lands before the idea',
						hashtags: ['memes', 'pov'],
						mode: base ? 'append' : 'replace'
					})
				};
			} else if (last?.name === 'transcribe_clip') {
				yield {
					type: 'delta',
					text: 'Transcript ready — ask me to turn it into timed captions and it will open an approval card.'
				};
			} else if (last?.name === 'propose_post_caption') {
				yield {
					type: 'delta',
					text: 'Caption draft updated — review it in the publish bar, then post when it reads right.'
				};
			} else {
				yield {
					type: 'delta',
					text: 'Done — that is applied now. Undo with ⌘Z if it is not right.'
				};
			}
			yield { type: 'done' };
			return;
		}

		if (signal.aborted) return;

		if (prompt.includes('transcribe') || prompt.includes('said') || prompt.includes('audio')) {
			yield { type: 'tool_call', call: call(id, 'transcribe_clip', {}) };
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('post') || prompt.includes('hashtag') || prompt.includes('publish')) {
			yield { type: 'tool_call', call: call(id, 'get_post_draft', {}) };
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('table')) {
			yield {
				type: 'delta',
				text: [
					'## Draft checklist',
					'',
					'| Step | Status |',
					'|:--|--:|',
					'| Captions placed | **2** |',
					'| Trim window | `0.0–6.0s` |',
					'| Post caption | needs a draft |'
				].join('\n')
			};
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('caption')) {
			yield {
				type: 'tool_call',
				call: call(id, 'propose_captions', {
					captions: [
						{ text: 'when the meme writes itself', y: 0.18, size: 0.08 },
						{ text: 'POV: AI did it', y: 0.84, size: 0.08 }
					]
				})
			};
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('trim') || prompt.includes('shorter')) {
			yield { type: 'tool_call', call: call(id, 'propose_trim', { startSec: 1, endSec: 6 }) };
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('noir') || prompt.includes('look')) {
			yield { type: 'tool_call', call: call(id, 'propose_look', { lookId: 'noir' }) };
			yield { type: 'done' };
			return;
		}

		if (prompt.includes('remove') || prompt.includes('delete')) {
			yield { type: 'tool_call', call: call(id, 'propose_remove_captions', { all: true }) };
			yield { type: 'done' };
			return;
		}

		yield {
			type: 'delta',
			text: [
				'**Mock assistant online.** Try one of these:',
				'- **add captions** — propose two captions',
				'- **post caption** — draft the publish caption + hashtags',
				'- **table** — render a Markdown table',
				'- `trim it` — propose a trim window',
				'- **apply noir** — propose a look',
				'',
				'Every edit opens an approval card; nothing changes until you tap Apply.'
			].join('\n')
		};
		yield {
			type: 'usage',
			costUnits: '0',
			balanceUnits: '0',
			model: 'mock',
			provider: 'mock',
			freeTier: false,
			promptTokens: 0,
			completionTokens: 0
		};
		yield { type: 'done' };
	}
}
