import { describe, expect, it } from 'vitest';
import {
	MEME_LOOKS,
	canvasFiltersSupported,
	memeLookCss,
	memeLookCssAt,
	memeLookOf,
	scaleFilterChain
} from './look';

describe('MEME_LOOKS', () => {
	it('has unique ids, labels, and non-empty css chains', () => {
		const ids = new Set(MEME_LOOKS.map((l) => l.id));
		expect(ids.size).toBe(MEME_LOOKS.length);
		for (const look of MEME_LOOKS) {
			expect(look.label.trim().length).toBeGreaterThan(0);
			expect(look.css.trim().length).toBeGreaterThan(0);
		}
	});

	it('starts with none (the default) and keeps every css chain url-free', () => {
		expect(MEME_LOOKS[0]?.id).toBe('none');
		expect(MEME_LOOKS[0]?.css).toBe('none');
		for (const look of MEME_LOOKS) {
			expect(look.css).not.toMatch(/url\(/i);
		}
	});
});

describe('memeLookOf', () => {
	it('accepts known ids and degrades everything else to none', () => {
		expect(memeLookOf('mono')).toBe('mono');
		expect(memeLookOf('deepfry')).toBe('deepfry');
		expect(memeLookOf('hacker')).toBe('none'); // unknown
		expect(memeLookOf('')).toBe('none');
		expect(memeLookOf(null)).toBe('none');
		expect(memeLookOf(42)).toBe('none');
		expect(memeLookOf({ id: 'mono' })).toBe('none');
	});
});

describe('memeLookCss', () => {
	it('resolves a id → css and falls back to none', () => {
		expect(memeLookCss('invert')).toBe('invert(1)');
		expect(memeLookCss('mono')).toBe('grayscale(1)');
		expect(memeLookCss('gone')).toBe('none');
	});
});

describe('canvasFiltersSupported', () => {
	it('runs in node without throwing (boolean result)', () => {
		expect(typeof canvasFiltersSupported()).toBe('boolean');
	});
});

describe('scaleFilterChain (look intensity)', () => {
	it('returns the preset untouched at full strength', () => {
		for (const look of MEME_LOOKS) {
			expect(scaleFilterChain(look.css, 1)).toBe(look.css);
		}
	});

	it('collapses to none at zero', () => {
		expect(scaleFilterChain('saturate(3.2) contrast(1.6)', 0)).toBe('none');
		expect(scaleFilterChain('grayscale(1)', 0)).toBe('none');
		expect(scaleFilterChain('none', 0.4)).toBe('none');
	});

	it('interpolates each component toward its identity', () => {
		// Multiplicative filters ease toward 1, additive ones toward 0.
		expect(scaleFilterChain('saturate(3.2) contrast(1.6)', 0.5)).toBe(
			'saturate(2.1) contrast(1.3)'
		);
		expect(scaleFilterChain('sepia(0.85) saturate(1.2)', 0.5)).toBe('sepia(0.425) saturate(1.1)');
		expect(scaleFilterChain('grayscale(1)', 0.5)).toBe('grayscale(0.5)');
	});

	it('keeps units on the scaled value', () => {
		expect(scaleFilterChain('hue-rotate(-12deg) saturate(1.6)', 0.5)).toBe(
			'hue-rotate(-6deg) saturate(1.3)'
		);
		expect(scaleFilterChain('blur(1.2px) brightness(1.12)', 0.5)).toBe(
			'blur(0.6px) brightness(1.06)'
		);
	});

	it('drops components that are already at their identity', () => {
		// At full strength the preset string is returned verbatim (above); the
		// pruning only shows once something actually scales. `contrast(1)` and
		// `brightness(1)` are no-ops at ANY strength, so they never survive.
		expect(scaleFilterChain('grayscale(1) contrast(1.5) brightness(1)', 0.99)).toBe(
			'grayscale(0.99) contrast(1.495)'
		);
	});

	it('clamps absurd intensities instead of producing nonsense', () => {
		expect(scaleFilterChain('grayscale(1)', 4)).toBe('grayscale(1)');
		expect(scaleFilterChain('grayscale(1)', -2)).toBe('none');
		expect(scaleFilterChain('grayscale(1)', Number.NaN)).toBe('grayscale(1)');
	});
});

describe('memeLookCssAt', () => {
	it('applies the intensity to a look id', () => {
		expect(memeLookCssAt('deepfry', 0.5)).toBe('saturate(2.1) contrast(1.3)');
		expect(memeLookCssAt('deepfry')).toBe(memeLookCss('deepfry'));
		expect(memeLookCssAt('deepfry', null)).toBe(memeLookCss('deepfry'));
		expect(memeLookCssAt('nope', 0.5)).toBe('none');
		expect(memeLookCssAt('mono', 0.25)).toBe('grayscale(0.25)');
	});
});
