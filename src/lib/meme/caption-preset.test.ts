import { describe, expect, it } from 'vitest';
import {
	CAPTION_PRESETS,
	CAPTION_STYLE_FIELDS,
	applyCaptionStyle,
	applyStyleToAll,
	captionPresetOf,
	captionPresetPatch,
	captionStyleOf
} from './caption-preset';
import {
	DEFAULT_BAR_OPACITY,
	DEFAULT_STROKE_WIDTH,
	MAX_LINE_HEIGHT,
	MIN_LINE_HEIGHT,
	makeOverlay,
	normalizeOverlay
} from './schema';
import { KARAOKE_MIN_WINDOW_MS } from './karaoke';

/**
 * The clipboard and the presets share one field list, so these pins protect two
 * failure modes at once: a preset that moves a caption the user placed, and a
 * "style" patch that quietly drops the knobs added after the clipboard was
 * written (outline width, bar opacity, alignment, karaoke).
 */
describe('captionStyleOf', () => {
	it('captures every appearance field with schema defaults filled in', () => {
		const style = captionStyleOf(makeOverlay({ text: 'hi', size: 0.12, color: '#fde047' }));
		expect(style.size).toBe(0.12);
		expect(style.color).toBe('#fde047');
		expect(style.strokeWidth).toBe(DEFAULT_STROKE_WIDTH);
		expect(style.barOpacity).toBe(DEFAULT_BAR_OPACITY);
		expect(style.align).toBe('center');
		expect(style.fx).toBe('none');
		expect(style.karaoke).toBe(false);
		expect(Object.keys(style).sort()).toEqual([...CAPTION_STYLE_FIELDS].sort());
	});

	it('never captures placement, text or timing', () => {
		const style = captionStyleOf(
			makeOverlay({ text: 'hi', x: 0.2, y: 0.8, startMs: 500, endMs: 1500 })
		);
		for (const layoutKey of ['x', 'y', 'text', 'id', 'startMs', 'endMs']) {
			expect(style).not.toHaveProperty(layoutKey);
		}
	});
});

describe('applyCaptionStyle', () => {
	it('changes the look but keeps the caption where it is', () => {
		const overlay = normalizeOverlay({
			text: 'stay put',
			x: 0.25,
			y: 0.75,
			startMs: 0,
			endMs: 2000
		})!;
		const styled = applyCaptionStyle(overlay, { color: '#22d3ee', size: 0.14, align: 'left' });
		expect(styled.x).toBe(overlay.x);
		expect(styled.y).toBe(overlay.y);
		expect(styled.text).toBe('stay put');
		expect(styled.startMs).toBe(0);
		expect(styled.endMs).toBe(2000);
		expect(styled.color).toBe('#22d3ee');
		expect(styled.size).toBe(0.14);
		expect(styled.align).toBe('left');
	});
});

describe('CAPTION_PRESETS', () => {
	it('ships four distinct looks with valid styles', () => {
		expect(CAPTION_PRESETS.map((p) => p.id)).toEqual(['classic', 'subtitle', 'karaoke', 'punch']);
		for (const preset of CAPTION_PRESETS) {
			// Every preset survives a schema round trip unchanged in shape.
			const overlay = normalizeOverlay({ text: 'x', ...preset.style })!;
			const back = captionStyleOf(overlay);
			expect(back.size).toBe(preset.style.size);
			expect(back.color).toBe(preset.style.color);
			expect(back.font).toBe(preset.style.font);
			expect(back.stroke).toBe(preset.style.stroke);
			expect(back.bar).toBe(preset.style.bar);
			expect(back.karaoke).toBe(preset.style.karaoke);
		}
	});

	it('only carries style keys — no way to move or retime a caption', () => {
		for (const preset of CAPTION_PRESETS) {
			for (const key of Object.keys(preset.style)) {
				expect(CAPTION_STYLE_FIELDS as ReadonlyArray<string>).toContain(key);
			}
		}
	});

	it('looks up by id and refuses unknown ids', () => {
		expect(captionPresetOf('karaoke')?.label).toBe('Karaoke');
		expect(captionPresetOf('nope')).toBeNull();
	});
});

describe('captionPresetPatch', () => {
	it('gives the karaoke preset a window when the caption has none', () => {
		const patch = captionPresetPatch(captionPresetOf('karaoke')!, { text: 'one two three' });
		expect(patch.karaoke).toBe(true);
		expect(patch.startMs).toBe(0);
		expect(patch.endMs).toBeGreaterThanOrEqual(KARAOKE_MIN_WINDOW_MS);
	});

	it('leaves an existing window alone', () => {
		const patch = captionPresetPatch(captionPresetOf('karaoke')!, {
			text: 'one two',
			startMs: 400,
			endMs: 3000
		});
		expect(patch.startMs).toBeUndefined();
		expect(patch.endMs).toBeUndefined();
	});

	it('adds no timing for presets that are not karaoke', () => {
		const patch = captionPresetPatch(captionPresetOf('classic')!, { text: 'one two' });
		expect(patch.startMs).toBeUndefined();
		expect(patch.endMs).toBeUndefined();
	});
});

describe('applyStyleToAll', () => {
	it('copies the look onto every other caption and leaves the source alone', () => {
		const source = makeOverlay({ text: 'source', color: '#22d3ee', size: 0.15, align: 'left' });
		const other = makeOverlay({ text: 'other', color: '#ffffff', size: 0.06, align: 'right' });
		const result = applyStyleToAll([source, other], source.id);
		expect(result[0]).toBe(source);
		expect(result[1]!.color).toBe('#22d3ee');
		expect(result[1]!.size).toBe(0.15);
		expect(result[1]!.align).toBe('left');
		// Identity, text and placement are per-caption.
		expect(result[1]!.text).toBe('other');
		expect(result[1]!.x).toBe(other.x);
		expect(result[1]!.y).toBe(other.y);
	});

	it('keeps each target its own timing', () => {
		const source = makeOverlay({ text: 'a', startMs: 0, endMs: 500 });
		const timed = makeOverlay({ text: 'b', startMs: 2000, endMs: 4000 });
		const [first, second] = applyStyleToAll([source, timed], source.id);
		expect(first!.startMs).toBe(0);
		expect(second!.startMs).toBe(2000);
		expect(second!.endMs).toBe(4000);
	});

	it('gives untimed targets a window when the source is karaoke', () => {
		const source = makeOverlay({ text: 'one two', karaoke: true, startMs: 0, endMs: 800 });
		const untimed = makeOverlay({ text: 'three four' });
		const [, target] = applyStyleToAll([source, untimed], source.id);
		expect(target!.karaoke).toBe(true);
		expect(target!.startMs).toBe(0);
		expect(target!.endMs).toBeGreaterThan(0);
	});

	it('returns the same list when the source id is unknown', () => {
		const overlays = [makeOverlay({ text: 'a' })];
		expect(applyStyleToAll(overlays, 'missing')).toBe(overlays);
	});
});

describe('presets are complete looks', () => {
	it('every preset sets line spacing inside the schema range', () => {
		for (const preset of CAPTION_PRESETS) {
			const patch = captionPresetPatch(preset, {
				text: 'two lines',
				startMs: undefined,
				endMs: undefined
			});
			expect(typeof patch.lineHeight, preset.id).toBe('number');
			expect(patch.lineHeight!, preset.id).toBeGreaterThanOrEqual(MIN_LINE_HEIGHT);
			expect(patch.lineHeight!, preset.id).toBeLessThanOrEqual(MAX_LINE_HEIGHT);
		}
	});

	it('applying a preset resets custom edge/fill colours to auto', () => {
		const styled = makeOverlay({
			text: 'custom',
			strokeColor: '#fde047',
			barColor: '#000000',
			lineHeight: 1.7
		});
		const subtitle = CAPTION_PRESETS.find((preset) => preset.id === 'subtitle')!;
		const next = applyCaptionStyle(styled, captionPresetPatch(subtitle, styled));
		expect(next.strokeColor).toBeUndefined();
		expect(next.barColor).toBeUndefined();
		// …and the preset's own spacing replaces the custom one.
		expect(next.lineHeight).toBe(1.3);
	});

	it('punch is tight, subtitle is airy', () => {
		const punch = CAPTION_PRESETS.find((preset) => preset.id === 'punch')!;
		const subtitle = CAPTION_PRESETS.find((preset) => preset.id === 'subtitle')!;
		expect(punch.style.lineHeight!).toBeLessThan(subtitle.style.lineHeight!);
	});
});
