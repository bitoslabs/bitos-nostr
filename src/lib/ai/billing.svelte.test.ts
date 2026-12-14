import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_AI_ENABLED: 'true', PUBLIC_AI_SERVICE_URL: 'https://ai.test' }
}));

vi.mock('./transport/registry', async () => {
	const { MockAdapter } = await import('./transport/mock');
	const adapter = new MockAdapter();
	return { createAdapter: () => adapter, aiAuth: {} };
});

const { aiBilling, formatPackPrice } = await import('./billing.svelte');
const { aiSession } = await import('./session.svelte');

async function pngFile(): Promise<File> {
	const canvas = document.createElement('canvas');
	canvas.width = 8;
	canvas.height = 8;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('no 2d context');
	ctx.fillStyle = '#111111';
	ctx.fillRect(0, 0, 8, 8);
	const blob = await new Promise<Blob>((resolve) => {
		canvas.toBlob((result) => resolve(result!), 'image/png');
	});
	return new File([blob], 'slip.png', { type: 'image/png' });
}

beforeEach(async () => {
	aiBilling.close();
	aiSession.balanceUnits = null;
	await aiBilling.openSheet();
	aiBilling.selectPack('starter');
	aiBilling.selectRail('lightning');
	aiBilling.selectCurrency('LAK');
});

afterEach(() => {
	aiBilling.close();
});

describe('credit top-ups', () => {
	it('loads packs and defaults to the Lightning rail', () => {
		expect(aiBilling.packs.map((pack) => pack.id)).toEqual(['starter', 'shop', 'business']);
		expect(aiBilling.rails).toEqual(['lightning', 'bank_qr']);
		expect(aiBilling.rail).toBe('lightning');
		expect(aiBilling.packId).toBe('starter');
		expect(aiBilling.priceLabel).toBe('1,000 sats');
	});

	it('creates a Lightning invoice and settles to paid', async () => {
		aiBilling.selectPack('shop');
		await aiBilling.create();
		expect(aiBilling.invoice).toContain('lnbc');
		expect(aiBilling.order?.status).toBe('pending');
		expect(aiBilling.waiting).toBe(true);

		await aiBilling.refreshOrder();
		expect(aiBilling.order?.status).toBe('pending');
		await aiBilling.refreshOrder();
		expect(aiBilling.order?.status).toBe('paid');
		await vi.waitFor(() => expect(aiSession.balanceUnits).toBe('120'));
	});

	it('switches to the bank QR rail and prices in the chosen currency', async () => {
		aiBilling.selectPack('starter');
		aiBilling.selectRail('bank_qr');
		aiBilling.selectCurrency('THB');
		// Whole baht, not minor units: the mock pack quotes THB 35 for 1,000
		// credits, matching ~1,000 sats. This used to read ฿0.35 (100× low).
		expect(aiBilling.priceLabel).toBe('35.00 ฿');

		await aiBilling.create();
		expect(aiBilling.order?.rail).toBe('bank_qr');
		expect(aiBilling.qrString).toBeTruthy();
		expect(aiBilling.invoice).toBeNull();

		await aiBilling.submitSlip(await pngFile());
		expect(aiBilling.order?.status).toBe('manual_review');
		expect(aiBilling.waiting).toBe(true);
	});

	it('does not create a second order for the same invoice', async () => {
		await aiBilling.create();
		const first = aiBilling.order?.id;
		await aiBilling.create();
		expect(aiBilling.order?.id).toBe(first);
	});

	it('loads and claims a gift into the balance', async () => {
		expect(aiBilling.gifts.map((gift) => gift.id)).toEqual(['mock-gift-welcome']);

		await aiBilling.claimGift('mock-gift-welcome');

		expect(aiBilling.gifts).toHaveLength(0);
		expect(aiBilling.claimedGifts[0]?.giftId).toBe('mock-gift-welcome');
		expect(aiSession.balanceUnits).toBe('1120');
		expect(aiBilling.giftError).toBeNull();
	});
});

describe('formatPackPrice', () => {
	/**
	 * The service quotes pack prices in WHOLE LAK/THB (its `fx.btcPriceMinor`
	 * is the minor-unit table): 1,000 sats ≈ ฿16 ≈ ₭11,000. THB used to be
	 * divided by 100 here, so a ฿16 pack read ฿0.16.
	 */
	it('formats whole baht, kip and sats', () => {
		expect(formatPackPrice('16', 'THB')).toMatch(/^16\.00\s*฿$/);
		expect(formatPackPrice('11000', 'LAK')).toMatch(/^11.000\s*₭$/);
		expect(formatPackPrice('1000', 'SAT')).toBe('1,000 sats');
	});

	it('keeps a larger pack readable', () => {
		expect(formatPackPrice('535000', 'LAK')).toMatch(/^535.000\s*₭$/);
		expect(formatPackPrice('800', 'THB')).toMatch(/^800\.00\s*฿$/);
	});

	it('returns junk unchanged instead of a wrong number', () => {
		expect(formatPackPrice('n/a', 'THB')).toBe('n/a');
	});
});
