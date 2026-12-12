import { describe, expect, it } from 'vitest';
import {
	ADJUST_RANGE,
	DEFAULT_ADJUST,
	adjustFilterCss,
	composeMediaFilter,
	isNeutralAdjust,
	normalizeAdjust
} from './media-filter';

/**
 * Manual colour adjust composes into the SAME filter string the look uses, so
 * the stage preview and `ctx.filter` export stay identical. These pins cover
 * the neutral case (old projects must render byte-identically) and the
 * tolerant parse.
 */
describe('normalizeAdjust', () => {
	it('returns neutral for missing or junk input', () => {
		for (const raw of [undefined, null, 42, 'bright', []]) {
			expect(normalizeAdjust(raw)).toEqual(DEFAULT_ADJUST);
		}
		expect(normalizeAdjust({ brightness: 'nope', contrast: Number.NaN })).toEqual(DEFAULT_ADJUST);
	});

	it('clamps each dial to its slider range', () => {
		const wild = normalizeAdjust({ brightness: 9, contrast: -4, saturation: 12 });
		expect(wild.brightness).toBe(ADJUST_RANGE.brightness.max);
		expect(wild.contrast).toBe(ADJUST_RANGE.contrast.min);
		expect(wild.saturation).toBe(ADJUST_RANGE.saturation.max);
	});

	it('keeps valid values on a round trip', () => {
		expect(normalizeAdjust({ brightness: 1.2, contrast: 0.9, saturation: 1.6 })).toEqual({
			brightness: 1.2,
			contrast: 0.9,
			saturation: 1.6
		});
	});
});

describe('isNeutralAdjust / adjustFilterCss', () => {
	it('treats identity as neutral and emits none', () => {
		expect(isNeutralAdjust(DEFAULT_ADJUST)).toBe(true);
		expect(adjustFilterCss(DEFAULT_ADJUST)).toBe('none');
	});

	it('emits only the dials that moved', () => {
		expect(adjustFilterCss({ brightness: 1.2, contrast: 1, saturation: 1 })).toBe(
			'brightness(1.2)'
		);
		expect(adjustFilterCss({ brightness: 1, contrast: 1, saturation: 0.5 })).toBe('saturate(0.5)');
		expect(adjustFilterCss({ brightness: 1.1, contrast: 0.9, saturation: 1.4 })).toBe(
			'brightness(1.1) contrast(0.9) saturate(1.4)'
		);
	});

	it('ignores sub-perceptual drift', () => {
		expect(isNeutralAdjust({ brightness: 1.001, contrast: 0.999, saturation: 1 })).toBe(true);
	});
});

describe('composeMediaFilter', () => {
	it('leaves the look alone when the adjust is neutral', () => {
		expect(composeMediaFilter('saturate(2.1) contrast(1.3)', DEFAULT_ADJUST)).toBe(
			'saturate(2.1) contrast(1.3)'
		);
	});

	it('applies the fix-up after the grade', () => {
		expect(
			composeMediaFilter('grayscale(1)', { brightness: 1.1, contrast: 1, saturation: 1 })
		).toBe('grayscale(1) brightness(1.1)');
	});

	it('works with no look at all', () => {
		expect(composeMediaFilter('none', DEFAULT_ADJUST)).toBe('none');
		expect(composeMediaFilter('', { brightness: 1, contrast: 1.2, saturation: 1 })).toBe(
			'contrast(1.2)'
		);
	});
});
