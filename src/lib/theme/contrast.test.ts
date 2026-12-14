import { describe, expect, it } from 'vitest';
import {
	AVATAR_INK,
	LINK_CONTRAST_MIN,
	avatarInkForHue,
	avatarToneForHue,
	hslHueOf,
	hslToHex,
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

describe('avatar initials', () => {
	it('converts HSL to hex at the reference points', () => {
		expect(hslToHex(0, 0, 0)).toBe('#000000');
		expect(hslToHex(0, 0, 100)).toBe('#ffffff');
		expect(hslToHex(0, 100, 50)).toBe('#ff0000');
		expect(hslToHex(120, 100, 50)).toBe('#00ff00');
	});

	it('picks the readable foreground for pale and deep hues', () => {
		// Lime (the hue that measured 1.7:1 with white) takes the dark ink.
		expect(avatarInkForHue(72)).toBe(AVATAR_INK.dark);
		// Deep blue keeps white.
		expect(avatarInkForHue(240)).toBe(AVATAR_INK.light);
	});

	it('never picks the worse of the two options, for any hue', () => {
		for (let hue = 0; hue < 360; hue += 10) {
			const bg = hslToHex(hue, 70, 50);
			const ink = avatarInkForHue(hue);
			const chosen = contrastRatio(ink, bg)!;
			const other = ink === AVATAR_INK.light ? AVATAR_INK.dark : AVATAR_INK.light;
			expect(chosen).toBeGreaterThanOrEqual(contrastRatio(other, bg)!);
			// And the worst case still clears the 3:1 non-text floor.
			expect(chosen).toBeGreaterThanOrEqual(3);
		}
	});

	it('nudges the fill until the initials clear 4.5:1, for every hue', () => {
		for (let hue = 0; hue < 360; hue += 5) {
			const tone = avatarToneForHue(hue);
			expect(tone.ratio, `hue ${hue}`).toBeGreaterThanOrEqual(4.5);
			// The identity hue survives the lightness nudge.
			expect(hslHueOf(tone.background)).toBeCloseTo(hue, 0);
		}
	});

	it('keeps the unmodified fill when it already passes', () => {
		// Deep blue at the default lightness: white initials already clear AA.
		const tone = avatarToneForHue(240);
		expect(tone.background).toBe(hslToHex(240, 70, 50));
		expect(tone.ink).toBe(AVATAR_INK.light);
	});
});
