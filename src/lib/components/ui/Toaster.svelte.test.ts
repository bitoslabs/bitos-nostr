import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Toaster from './Toaster.svelte';
import { toasts } from '$lib/stores/toasts.svelte';

/**
 * Toasts are top-anchored and the studio's editor-mode tabs live in the same
 * band, so the card must not swallow taps meant for the page. These tests pin
 * the two properties that make that safe: the card is click-through while its
 * buttons keep taking events, and the region is announced politely.
 *
 * They assert class contracts rather than computed styles — the component test
 * harness renders without the global stylesheet, so `pointer-events-none` has
 * no computed effect there. The real hit-test is in the studio audit.
 *
 * One render, two notifications: a second `render(Toaster)` in the same file
 * leaves the first instance mounted and the locators get ambiguous.
 */
describe('Toaster', () => {
	it('is click-through with working buttons and polite announcements', async () => {
		toasts.items = [];
		const screen = await render(Toaster);
		let ran = 0;
		const first = toasts.info('recovered your last draft', 0);
		const second = toasts.push('posted to Bitz', 'info', 0, {
			label: 'View',
			run: () => (ran += 1)
		});
		try {
			await expect.element(screen.getByText('recovered your last draft')).toBeVisible();
			expect(document.querySelector('[aria-live="polite"]')).not.toBeNull();

			const message = screen.getByText('recovered your last draft').element() as HTMLElement;
			const card = message.closest('.glass') as HTMLElement;
			expect(card.className).toContain('pointer-events-none');
			const dismiss = card.querySelector('button[aria-label="Dismiss"]') as HTMLElement;
			expect(dismiss.className).toContain('pointer-events-auto');

			// The action button keeps working even though the card is click-through.
			const actionCard = screen
				.getByText('posted to Bitz')
				.element()
				.closest('.glass') as HTMLElement;
			const view = actionCard.querySelector('button:not([aria-label="Dismiss"])') as HTMLElement;
			expect(view.textContent?.trim()).toBe('View');
			expect(view.className).toContain('pointer-events-auto');
			view.click();
			await expect.poll(() => ran).toBe(1);
			expect(toasts.items.some((t) => t.id === second)).toBe(false);
		} finally {
			toasts.dismiss(first);
			toasts.dismiss(second);
		}
	});
});
