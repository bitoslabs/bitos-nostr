import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_AI_ENABLED: 'true', PUBLIC_AI_SERVICE_URL: 'https://ai.test' }
}));

vi.mock('./transport/registry', async () => {
	const { MockAdapter } = await import('./transport/mock');
	const adapter = new MockAdapter();
	return { createAdapter: () => adapter, aiAuth: {} };
});

const { aiBilling } = await import('./billing.svelte');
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
		expect(aiBilling.priceLabel).toBe('0.35 ฿');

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
