import { describe, expect, it } from 'vitest';
import {
	CAPTION_ALIGNS,
	DEFAULT_BAR_OPACITY,
	DEFAULT_STROKE_WIDTH,
	normalizeOverlay
} from './schema';

/**
 * Caption typography used to be fixed beyond size/colour: alignment was
 * hard-coded centre, the outline width a constant 0.08 of the font size, and
 * the bar always 55% black. These pins keep the new knobs tolerant (junk falls
 * back to the old look) and keep old slots byte-identical after a parse.
 */
describe('caption align / strokeWidth / barOpacity', () => {
	const base = { id: 'c1', text: 'hello' };

	it('defaults to the historical look when the fields are absent', () => {
		const overlay = normalizeOverlay(base)!;
		expect(overlay.align).toBe('center');
		expect(overlay.strokeWidth).toBe(DEFAULT_STROKE_WIDTH);
		expect(overlay.barOpacity).toBe(DEFAULT_BAR_OPACITY);
	});

	it('keeps valid values on a round trip', () => {
		const overlay = normalizeOverlay({
			...base,
			align: 'left',
			strokeWidth: 0.15,
			barOpacity: 0.8
		})!;
		expect(overlay.align).toBe('left');
		expect(overlay.strokeWidth).toBeCloseTo(0.15, 6);
		expect(overlay.barOpacity).toBeCloseTo(0.8, 6);
	});

	it('accepts every declared alignment and rejects anything else', () => {
		for (const align of CAPTION_ALIGNS) {
			expect(normalizeOverlay({ ...base, align })!.align).toBe(align);
		}
		for (const align of ['justify', 'LEFT', '', 42, null]) {
			expect(normalizeOverlay({ ...base, align })!.align).toBe('center');
		}
	});

	it('clamps the numeric knobs instead of trusting the file', () => {
		expect(normalizeOverlay({ ...base, strokeWidth: 9 })!.strokeWidth).toBe(0.2);
		expect(normalizeOverlay({ ...base, strokeWidth: -1 })!.strokeWidth).toBe(0);
		expect(normalizeOverlay({ ...base, strokeWidth: 'thick' })!.strokeWidth).toBe(
			DEFAULT_STROKE_WIDTH
		);
		expect(normalizeOverlay({ ...base, barOpacity: 4 })!.barOpacity).toBe(1);
		expect(normalizeOverlay({ ...base, barOpacity: -0.5 })!.barOpacity).toBe(0);
		expect(normalizeOverlay({ ...base, barOpacity: Number.NaN })!.barOpacity).toBe(
			DEFAULT_BAR_OPACITY
		);
	});
});
