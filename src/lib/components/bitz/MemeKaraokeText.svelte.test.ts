import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MemeKaraokeText from './MemeKaraokeText.svelte';
import { makeOverlay } from '$lib/meme/schema';
import { DEFAULT_KARAOKE_COLOR } from '$lib/meme/karaoke';

/**
 * The stage preview and the export must light the same word at the same
 * millisecond. `paintOverlay` is pinned in render-caption-style.test.ts; this
 * pins the DOM twin the two shells actually render.
 */
const overlay = (patch: Parameters<typeof makeOverlay>[0] = {}) =>
	makeOverlay({
		text: 'one two',
		caps: false,
		karaoke: true,
		startMs: 0,
		endMs: 600,
		...patch
	});

/** `style.color` normalises hex to rgb(), so compare in that form. */
const rgb = (hex: string) => {
	const value = hex.replace('#', '');
	return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
};

describe('MemeKaraokeText', () => {
	it('keeps the text intact and lights only the sung word', async () => {
		const screen = await render(MemeKaraokeText, { overlay: overlay(), text: 'one two', atMs: 0 });
		const first = screen.getByText('one').element() as HTMLElement;
		const second = screen.getByText('two').element() as HTMLElement;
		expect(first.style.color).toBe(rgb(DEFAULT_KARAOKE_COLOR));
		expect(second.style.color).toBe(rgb('#ffffff'));
		// Spacing is a text node between the spans, not part of either word.
		expect(first.parentElement?.textContent).toBe('one two');
	});

	it('moves the highlight as the clock advances', async () => {
		const screen = await render(MemeKaraokeText, {
			overlay: overlay(),
			text: 'one two',
			atMs: 450
		});
		const first = screen.getByText('one').element() as HTMLElement;
		const second = screen.getByText('two').element() as HTMLElement;
		expect(first.style.color).toBe(rgb(DEFAULT_KARAOKE_COLOR));
		expect(second.style.color).toBe(rgb(DEFAULT_KARAOKE_COLOR));
	});

	it('honours the chosen highlight', async () => {
		const screen = await render(MemeKaraokeText, {
			overlay: overlay({ karaokeColor: '#a3e635' }),
			text: 'one two',
			atMs: 5000
		});
		expect((screen.getByText('one').element() as HTMLElement).style.color).toBe(rgb('#a3e635'));
	});

	it('leaves everything in the base colour without a clock', async () => {
		const screen = await render(MemeKaraokeText, {
			overlay: overlay(),
			text: 'one two'
		});
		expect((screen.getByText('one').element() as HTMLElement).style.color).toBe(rgb('#ffffff'));
	});

	it('preserves newlines between words', async () => {
		const screen = await render(MemeKaraokeText, {
			overlay: overlay(),
			text: 'one\ntwo',
			atMs: 0
		});
		expect((screen.getByText('one').element() as HTMLElement).parentElement?.textContent).toBe(
			'one\ntwo'
		);
	});
});
