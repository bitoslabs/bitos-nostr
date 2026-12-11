import { describe, expect, it } from 'vitest';
import { peaksFromSamples, playedFraction, trimViewWindow } from './waveform';

function samples(values: number[]): Float32Array {
	return Float32Array.from(values);
}

describe('peaksFromSamples', () => {
	it('keeps the loudest sample per bucket', () => {
		const { peaks, durationSec } = peaksFromSamples(samples([0, 0.5, -0.9, 0.1]), 1000, 2);
		expect(peaks).toHaveLength(2);
		// Normalized to the loudest peak in the clip (0.9 → 1).
		expect(peaks[0]!).toBeCloseTo(0.5 / 0.9, 3);
		expect(peaks[1]!).toBeCloseTo(1, 3);
		expect(durationSec).toBeCloseTo(0.004);
	});

	it('returns an empty set for no samples or a bad rate', () => {
		expect(peaksFromSamples(samples([]), 1000, 8).durationSec).toBe(0);
		expect(peaksFromSamples(samples([1, 2]), 0).durationSec).toBe(0);
	});

	it('normalizes quiet audio so the strip stays readable', () => {
		const { peaks } = peaksFromSamples(samples([0.01, -0.02, 0.015, -0.018]), 1000, 2);
		expect(Math.max(...peaks)).toBeCloseTo(1);
	});
});

describe('playedFraction', () => {
	it('is full when there is no cut or natural length', () => {
		expect(playedFraction(2, undefined)).toBe(1);
		expect(playedFraction(0, 1500)).toBe(1);
	});

	it('reflects the cut, clamped to the clip', () => {
		expect(playedFraction(2, 1000)).toBeCloseTo(0.5);
		expect(playedFraction(2, 9000)).toBe(1);
		expect(playedFraction(2, -5)).toBe(0);
	});

	it('trimViewWindow: full view, then a padded window around the trim', () => {
		expect(trimViewWindow(30, 4, 6, false)).toEqual({ start: 0, end: 30 });
		expect(trimViewWindow(30, 4, 6, true)).toEqual({ start: 3.75, end: 6.25 });
		// clamped at the ends of the sound
		expect(trimViewWindow(30, 0, 0.5, true)).toEqual({ start: 0, end: 0.75 });
		expect(trimViewWindow(30, 29.8, 30, true)).toEqual({ start: 29.55, end: 30 });
		// zero-length trims keep a usable span
		const tiny = trimViewWindow(30, 10, 10, true);
		expect(tiny.end - tiny.start).toBeGreaterThanOrEqual(0.4);
	});
});
