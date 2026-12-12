import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MemeCaptionOverlayList from './MemeCaptionOverlayList.svelte';
import { makeOverlay } from '$lib/meme/schema';

/**
 * Caption placement presets.
 *
 * Free drag was the only way to place a caption: the row's chevrons nudge by
 * 5% of the stage, so parking a caption in a safe area took several taps and a
 * steady hand. The presets (Top / Middle / Bottom) write one normalized `y`
 * through the same patch path the chevrons use — this pins that contract and
 * the pressed state the row reads back.
 */
function setup(y: number, overlays = 1) {
	const list = Array.from({ length: overlays }, (_, i) =>
		makeOverlay({ text: i === 0 ? 'hello' : `caption ${i + 1}`, y })
	);
	const overlay = list[0]!;
	const patchOverlay = vi.fn();
	const onApplyStyleToAll = vi.fn();
	const screen = render(MemeCaptionOverlayList, {
		overlays: list,
		selectedId: overlay.id,
		timingId: null,
		fxId: null,
		mediaKind: 'video',
		timelineActive: true,
		busy: false,
		patchOverlay,
		moveOverlay: vi.fn(),
		moveOverlayRow: vi.fn(),
		removeOverlay: vi.fn(),
		onAddClassic: vi.fn(),
		onApplyStyleToAll
	});
	return { screen, overlay, patchOverlay, onApplyStyleToAll };
}

describe('caption position presets', () => {
	it('offers the three safe-area slots', async () => {
		const { screen } = await setup(0.5);
		const group = screen.getByRole('group', { name: /Caption 1 position/i });
		await expect.element(group).toBeVisible();
		for (const label of ['Top', 'Middle', 'Bottom']) {
			await expect.element(screen.getByRole('button', { name: label, exact: true })).toBeVisible();
		}
	});

	it('moves the caption to the tapped slot', async () => {
		const { screen, patchOverlay } = await setup(0.5);
		(screen.getByRole('button', { name: 'Bottom', exact: true }).element() as HTMLElement).click();
		expect(patchOverlay).toHaveBeenCalledWith(expect.any(String), { y: 0.88 });
		(screen.getByRole('button', { name: 'Top', exact: true }).element() as HTMLElement).click();
		expect(patchOverlay).toHaveBeenCalledWith(expect.any(String), { y: 0.1 });
	});

	it('marks the slot the caption currently sits in', async () => {
		const { screen } = await setup(0.88);
		await expect
			.element(screen.getByRole('button', { name: 'Bottom', exact: true }))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(screen.getByRole('button', { name: 'Top', exact: true }))
			.toHaveAttribute('aria-pressed', 'false');
	});
});

describe('caption alignment + strength', () => {
	it('writes align through the same patch path and marks the active edge', async () => {
		const { screen, patchOverlay } = await setup(0.5);
		(
			screen.getByRole('button', { name: 'Align left', exact: true }).element() as HTMLElement
		).click();
		expect(patchOverlay).toHaveBeenCalledWith(expect.any(String), { align: 'left' });
		// makeOverlay defaults the field to centre, so centre reads as active.
		await expect
			.element(screen.getByRole('button', { name: 'Align center', exact: true }))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(screen.getByRole('button', { name: 'Align right', exact: true }))
			.toHaveAttribute('aria-pressed', 'false');
	});

	it('exposes the outline width only while the outline is on', async () => {
		const { screen } = await setup(0.5);
		// makeOverlay defaults stroke: true → the knob is there.
		const outline = screen.getByRole('slider', { name: /outline width/i });
		await expect.element(outline).toBeVisible();
	});

	it('exposes the bar opacity only while the bar is on', async () => {
		const { screen } = await setup(0.5);
		// makeOverlay defaults bar: false → no bar knob until the toggle is on.
		expect(screen.getByRole('slider', { name: /bar opacity/i }).elements()).toHaveLength(0);
	});
});

describe('multi-line caption editing', () => {
	it('accepts a newline and patches the raw text', async () => {
		const { screen, patchOverlay } = await setup(0.5);
		const field = screen.getByRole('textbox', { name: 'Caption 1 text' });
		await expect.element(field).toBeVisible();
		// The renderer splits on \n; the old single-line <input> made a second
		// line impossible to type on desktop.
		await field.fill('when the\nmempool clears');
		expect(patchOverlay).toHaveBeenCalledWith(expect.any(String), {
			text: 'when the\nmempool clears'
		});
	});
});

describe('apply-this-look-to-all', () => {
	it('offers the action only when there is more than one caption', async () => {
		const single = await setup(0.5, 1);
		expect(
			single.screen.getByRole('button', { name: /look to all captions/i }).elements()
		).toHaveLength(0);

		const pair = await setup(0.5, 2);
		await expect
			.element(pair.screen.getByRole('button', { name: /Apply caption 1 look to all captions/i }))
			.toBeVisible();
	});

	it('reports the source caption so the shell can copy its look', async () => {
		const { screen, overlay, onApplyStyleToAll } = await setup(0.5, 2);
		(
			screen
				.getByRole('button', { name: /Apply caption 1 look to all captions/i })
				.element() as HTMLElement
		).click();
		expect(onApplyStyleToAll).toHaveBeenCalledWith(overlay.id);
	});
});
