import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import PopoverFixture from './PopoverFixture.svelte';
import { popovers } from '$lib/stores/popovers.svelte';

/**
 * A floated popover's content used to be dead: the panel was portaled to
 * <body>, and Svelte 5 dispatches delegated click handlers from the component
 * root, so a button inside the panel never ran its handler. These tests mount a
 * real Svelte handler inside a floated panel — the exact broken path — and pin
 * the two properties that fix it: the handler runs, and the panel stays in the
 * component tree (no portal).
 */
describe('Popover (floated)', () => {
	it('runs a child button handler and keeps the panel in the tree', async () => {
		popovers.close();
		let picks = 0;
		const screen = await render(PopoverFixture, { onPick: () => (picks += 1) });
		try {
			await screen.getByText('Open').click();
			const menu = document.querySelector('[role="menu"]');
			expect(menu).not.toBeNull();
			// No portal: the panel is inside the fixture, not a body child.
			expect(menu!.closest('[data-fixture-root]')).not.toBeNull();
			expect(menu!.parentElement).not.toBe(document.body);

			await screen.getByText('Pick').click();
			await expect.poll(() => picks).toBe(1);
		} finally {
			popovers.close();
		}
	});

	it('marks keep-open panels so the layout handler can skip them', async () => {
		popovers.close();
		const screen = await render(PopoverFixture, { onPick: () => {}, keepOpen: true });
		try {
			await screen.getByText('Open').click();
			const menu = document.querySelector('[role="menu"]');
			expect(menu?.hasAttribute('data-popover-keep-open')).toBe(true);
			// The click still reaches the child handler with the marker present.
			await screen.getByText('Pick').click();
			expect(document.querySelector('[role="menu"]')).not.toBeNull();
		} finally {
			popovers.close();
		}
	});
});
