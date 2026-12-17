/**
 * Prepaid credit top-ups for the built-in AI service.
 *
 * Thin client over `/v1/billing/*` (see bdgo-ai-service `docs/payments.md`):
 * packs → Lightning invoice or bank QR → poll the order → credits appear.
 * The AI never calls these endpoints; only the creator's taps do.
 */
import { toasts } from '$lib/stores/toasts.svelte';
import {
	AiError,
	type AiBillingAdapter,
	type AiCreditPack,
	type AiGift,
	type AiGiftClaim,
	type AiOrder,
	type AiPacksResponse,
	type AiPaymentMethods
} from './transport/types';
import { createAdapter } from './transport/registry';
import { aiSession } from './session.svelte';

export type TopUpRail = 'lightning' | 'bank_qr';
export type TopUpCurrency = 'LAK' | 'THB';

/** Display order for the bank currencies the service may enable. */
const CURRENCY_ORDER: TopUpCurrency[] = ['LAK', 'THB'];

const POLL_MS = 3000;
const MAX_POLLS = 100;

/** The built-in and mock adapters implement billing; BYO adapters do not. */
function asBillingAdapter(): AiBillingAdapter {
	const adapter = createAdapter() as Partial<AiBillingAdapter>;
	if (
		typeof adapter.packs !== 'function' ||
		typeof adapter.topUpLightning !== 'function' ||
		typeof adapter.topUpBankQr !== 'function' ||
		typeof adapter.order !== 'function' ||
		typeof adapter.submitSlip !== 'function'
	) {
		throw new AiError('provider_unavailable', 'Top-ups are only available on the built-in AI.');
	}
	return adapter as AiBillingAdapter;
}

/** Gifts are additive; an older service without them must not break top-ups. */
function asGiftAdapter(): AiBillingAdapter {
	const adapter = createAdapter() as Partial<AiBillingAdapter>;
	if (typeof adapter.gifts !== 'function' || typeof adapter.claimGift !== 'function') {
		throw new AiError('provider_unavailable', 'Gifts are only available on the built-in AI.');
	}
	return adapter as AiBillingAdapter;
}

/**
 * Format a credit PACK price.
 *
 * The service's pack prices are WHOLE currency units for LAK/THB — verified
 * against its own `fx.btcPriceMinor` (1,000 sats ≈ ฿16 ≈ ₭11,000; the FX table
 * is the one that is in minor units). Dividing THB by 100 made a ฿16 pack read
 * ฿0.16 — a 100× underquote. Sats are sats.
 */
export function formatPackPrice(amount: string, currency: 'SAT' | TopUpCurrency): string {
	const value = Number(amount);
	if (!Number.isFinite(value)) return amount;
	if (currency === 'SAT') return `${value.toLocaleString()} sats`;
	if (currency === 'THB')
		return `${value.toLocaleString(undefined, { minimumFractionDigits: 2 })} ฿`;
	return `${value.toLocaleString()} ₭`;
}

/** Downscale a slip photo before upload (keeps the request small). */
async function fileToDataUrl(file: File, maxSide = 1600): Promise<string> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Could not read that image.');
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return canvas.toDataURL('image/jpeg', 0.85);
}

class AiBillingStore {
	open = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);

	packs = $state<AiCreditPack[]>([]);
	methods = $state<AiPaymentMethods | null>(null);
	rail = $state<TopUpRail>('lightning');
	currency = $state<TopUpCurrency>('LAK');
	packId = $state<string | null>(null);

	creating = $state(false);
	order = $state<AiOrder | null>(null);
	invoice = $state<string | null>(null);
	qrString = $state<string | null>(null);
	slipBusy = $state(false);

	gifts = $state<AiGift[]>([]);
	claimedGifts = $state<AiGiftClaim[]>([]);
	giftsLoading = $state(false);
	claimingGiftId = $state<string | null>(null);
	giftError = $state<string | null>(null);

	private timer: ReturnType<typeof setInterval> | undefined;
	private polls = 0;
	private idempotencyKey: string | null = null;

	get selectedPack(): AiCreditPack | null {
		return this.packs.find((pack) => pack.id === this.packId) ?? this.packs[0] ?? null;
	}

	/**
	 * Rail allow-list. A rail button only exists when the service lists it in
	 * `paymentMethods.rails` AND its own config says it is usable. Bank QR with
	 * no enabled currency is listed-but-unservable, so it must not appear (the
	 * user would get a QR button that cannot quote a price).
	 */
	get rails(): TopUpRail[] {
		const rails = this.methods?.rails ?? [];
		const out: TopUpRail[] = [];
		if (rails.includes('lightning') && this.methods?.lightning?.enabled !== false)
			out.push('lightning');
		if (
			rails.includes('bank_qr') &&
			this.methods?.bankQr?.enabled !== false &&
			this.bankCurrencies.length > 0
		)
			out.push('bank_qr');
		return out;
	}

	/** Bank currencies the service actually accepts, in display order. */
	get bankCurrencies(): TopUpCurrency[] {
		const allowed = this.methods?.bankQr?.currencies ?? [];
		return CURRENCY_ORDER.filter((currency) => allowed.includes(currency));
	}

	/** True when a price can be quoted and paid — used to gate the pay button. */
	get canTopUp(): boolean {
		return this.rails.length > 0 && this.selectedPack !== null;
	}

	/** The currency a pack price is quoted in, given the selected rail. */
	get priceCurrency(): 'SAT' | TopUpCurrency {
		return this.rail === 'lightning' ? 'SAT' : this.currency;
	}

	get priceLabel(): string {
		const pack = this.selectedPack;
		if (!pack) return '';
		return formatPackPrice(pack.prices[this.priceCurrency], this.priceCurrency);
	}

	get creditsLabel(): string {
		const pack = this.selectedPack;
		return pack ? `${Number(pack.credits).toLocaleString()} credits` : '';
	}

	get waiting(): boolean {
		return (
			this.order !== null &&
			(this.order.status === 'pending' || this.order.status === 'manual_review')
		);
	}

	async openSheet(): Promise<void> {
		this.open = true;
		await Promise.all([this.load(), this.loadGifts()]);
	}

	close(): void {
		this.stopPolling();
		this.open = false;
		this.order = null;
		this.invoice = null;
		this.qrString = null;
		this.error = null;
		this.creating = false;
		this.idempotencyKey = null;
		this.claimingGiftId = null;
		this.giftError = null;
	}

	/** Fetch packs once per sheet open (payment rails can change server-side). */
	async load(): Promise<void> {
		if (this.loading) return;
		this.loading = true;
		this.error = null;
		try {
			const billing = asBillingAdapter();
			const response: AiPacksResponse = await billing.packs();
			this.packs = response.packs;
			this.methods = response.paymentMethods;
			const rails = this.rails;
			if (!rails.includes(this.rail) && rails.length) this.rail = rails[0];
			const currencies = this.bankCurrencies;
			if (currencies.length && !currencies.includes(this.currency)) this.currency = currencies[0];
			if (!this.packId) this.packId = this.packs[0]?.id ?? null;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Could not load credit packs.';
		} finally {
			this.loading = false;
		}
	}

	/** Gifts are optional and must never block the top-up sheet. */
	async loadGifts(): Promise<void> {
		if (this.giftsLoading) return;
		this.giftsLoading = true;
		this.giftError = null;
		try {
			const adapter = asGiftAdapter();
			const response = await adapter.gifts();
			this.gifts = response.gifts;
			this.claimedGifts = response.claimed;
		} catch (error) {
			this.giftError = error instanceof Error ? error.message : 'Could not load gifts.';
		} finally {
			this.giftsLoading = false;
		}
	}

	async claimGift(id: string): Promise<void> {
		if (this.claimingGiftId) return;
		const gift = this.gifts.find((item) => item.id === id);
		if (!gift) return;
		this.claimingGiftId = id;
		this.giftError = null;
		try {
			const adapter = asGiftAdapter();
			const result = await adapter.claimGift(id);
			this.gifts = this.gifts.filter((item) => item.id !== id);
			this.claimedGifts = [result.claim, ...this.claimedGifts.filter((item) => item.giftId !== id)];
			if (result.balanceUnits) aiSession.balanceUnits = result.balanceUnits;
			toasts.success(
				result.applied
					? `Gift claimed — ${Number(result.claim.amountUnits).toLocaleString()} credits added.`
					: 'Gift already claimed.',
				3500
			);
		} catch (error) {
			this.giftError = error instanceof Error ? error.message : 'Could not claim that gift.';
		} finally {
			this.claimingGiftId = null;
		}
	}

	selectPack(id: string): void {
		if (this.order) return;
		this.packId = id;
	}

	selectRail(rail: TopUpRail): void {
		if (this.order || !this.rails.includes(rail)) return;
		this.rail = rail;
	}

	selectCurrency(currency: TopUpCurrency): void {
		if (this.order || !this.bankCurrencies.includes(currency)) return;
		this.currency = currency;
	}

	/** Create the invoice / QR for the selected pack. */
	async create(): Promise<void> {
		if (this.creating || this.order) return;
		const pack = this.selectedPack;
		if (!pack) return;
		// Never post an order on a rail the service has not offered.
		if (!this.rails.includes(this.rail)) return;
		this.creating = true;
		this.error = null;
		this.idempotencyKey ??= crypto.randomUUID();
		try {
			const adapter = asBillingAdapter();
			const result =
				this.rail === 'lightning'
					? await adapter.topUpLightning({
							packId: pack.id,
							idempotencyKey: this.idempotencyKey
						})
					: await adapter.topUpBankQr({
							currency: this.currency,
							packId: pack.id,
							idempotencyKey: this.idempotencyKey
						});
			this.order = result.order;
			this.invoice = result.invoice ?? result.order.qrOrInvoice ?? null;
			this.qrString = result.qrString ?? null;
			this.startPolling();
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Could not create the invoice.';
		} finally {
			this.creating = false;
		}
	}

	/** Upload a transfer slip for the bank rail (manual verification path). */
	async submitSlip(file: File): Promise<void> {
		if (!this.order || this.slipBusy) return;
		this.slipBusy = true;
		this.error = null;
		try {
			const adapter = asBillingAdapter();
			const dataUrl = await fileToDataUrl(file);
			const result = await adapter.submitSlip(this.order.id, dataUrl);
			this.order = { ...this.order, status: result.status as AiOrder['status'] };
			if (result.status === 'paid') this.settlePaid();
			else if (result.status === 'manual_review') this.stopPolling();
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Could not verify that slip.';
		} finally {
			this.slipBusy = false;
		}
	}

	/** Manual "I paid" check — also what the poller does automatically. */
	async refreshOrder(): Promise<void> {
		if (!this.order) return;
		await this.tick();
	}

	private startPolling(): void {
		this.stopPolling();
		this.polls = 0;
		this.timer = setInterval(() => void this.tick(), POLL_MS);
	}

	private stopPolling(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = undefined;
	}

	private async tick(): Promise<void> {
		if (!this.order) return;
		if (
			this.order.status === 'paid' ||
			this.order.status === 'expired' ||
			this.order.status === 'failed'
		) {
			this.stopPolling();
			return;
		}
		this.polls += 1;
		if (this.polls > MAX_POLLS) {
			this.stopPolling();
			return;
		}
		try {
			const adapter = asBillingAdapter();
			const order = await adapter.order(this.order.id);
			this.order = order;
			if (order.status === 'paid') this.settlePaid();
			else if (order.status === 'expired' || order.status === 'failed') this.stopPolling();
		} catch {
			/* transient — the next poll retries */
		}
	}

	private settlePaid(): void {
		this.stopPolling();
		toasts.success('Credits added — you can keep creating.', 3500);
		void (async () => {
			try {
				const adapter = createAdapter();
				const balance = await adapter.balance?.();
				if (balance) aiSession.balanceUnits = balance.balanceUnits;
			} catch {
				/* the chip refreshes on the next turn anyway */
			}
		})();
	}
}

export const aiBilling = new AiBillingStore();
