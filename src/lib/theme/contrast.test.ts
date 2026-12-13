import { describe, expect, it } from 'vitest';
import {
	LINK_CONTRAST_MIN,
	contrastRatio,
	readableAccentColor,
	readableAccentShade,
	relativeLuminance
} from './contrast';
import { accentOptions, accentScale } from './colors';

/**
 * Accent text has to be readable whatever accent the user picks — the orange
 * light step measures 2.8:1 on white, which is what started this. These tests
 * run every shipped palette against both page backgrounds, so a new accent
 * can't land unreadable.
 */
const LIGHT_PAGE = '#ffffff';
const DARK_PAGE = '#0a0a0f';

describe('contrast maths', () => {
	it('matches the WCAG reference values', () => {
		expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
		expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
		expect(relativeLuminance('#000000')).toBe(0);
		expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
	});

	it('rejects non-hex input instead of guessing', () => {
		expect(relativeLuminance('rgb(0,0,0)')).toBeNull();
		expect(contrastRatio('nope', '#fff')).toBeNull();
	});
});

describe('readableAccentShade', () => {
	const scale = accentScale.orange!;

	it('drops to a darker step when the 500 is too light for the page', () => {
		const picked = readableAccentShade(scale, LIGHT_PAGE)!;
		expect(picked.shade).not.toBe('500');
		expect(picked.ratio).toBeGreaterThanOrEqual(LINK_CONTRAST_MIN);
	});

	it('keeps the brand step when it already passes', () => {
		// A near-black page clears the bright steps.
		const picked = readableAccentShade(scale, DARK_PAGE)!;
		expect(picked.ratio).toBeGreaterThanOrEqual(LINK_CONTRAST_MIN);
		expect(['300', '400', '500']).toContain(picked.shade);
	});

	it('returns the best available rather than nothing when the bar is unreachable', () => {
		const picked = readableAccentShade(scale, LIGHT_PAGE, 21.5)!;
		expect(picked.ratio).toBeLessThan(21.5);
		expect(picked.ratio).toBeGreaterThan(1);
	});

	it('returns null for an empty scale', () => {
		expect(readableAccentShade({}, LIGHT_PAGE)).toBeNull();
		expect(readableAccentColor({}, LIGHT_PAGE)).toBeNull();
	});
});

describe('every shipped accent', () => {
	for (const option of accentOptions) {
		const scale = accentScale[option.key];
		if (!scale) continue;

		it(`${option.key} has a readable text step on light`, () => {
			const picked = readableAccentShade(scale, LIGHT_PAGE);
			expect(picked).not.toBeNull();
			expect(picked!.ratio).toBeGreaterThanOrEqual(LINK_CONTRAST_MIN);
		});

		it(`${option.key} has a readable text step on dark`, () => {
			const picked = readableAccentShade(scale, DARK_PAGE);
			expect(picked).not.toBeNull();
			expect(picked!.ratio).toBeGreaterThanOrEqual(LINK_CONTRAST_MIN);
		});
	}
});
