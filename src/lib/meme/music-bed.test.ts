import { describe, expect, it } from 'vitest';
import { BED_FADE_SEC, DEFAULT_BED_GAIN, fillBedSamples, normalizeBedGain } from './music-bed';

/**
 * The bed's fill maths decides whether background music loops cleanly or clicks
 * at the seam, so it is pinned here rather than only exercised through an export.
 */
const ramp = (n: number) => Float32Array.from({ length: n }, (_, i) => (i + 1) / n);

describe('normalizeBedGain', () => {
	it('defaults, clamps and rejects junk', () => {
		expect(normalizeBedGain(undefined)).toBe(DEFAULT_BED_GAIN);
		expect(normalizeBedGain(Number.NaN)).toBe(DEFAULT_BED_GAIN);
		expect(normalizeBedGain(0.25)).toBe(0.25);
		expect(normalizeBedGain(9)).toBe(1);
		expect(normalizeBedGain(-3)).toBe(0);
	});
});

describe('fillBedSamples', () => {
	const source = ramp(100); // 0.01 … 1.0

	it('loops the source to fill a longer bed', () => {
		const out = fillBedSamples(source, 100, 250, 100, { loop: true, gain: 1, fadeSec: 0 });
		expect(out.length).toBe(250);
		expect(out[0]).toBeCloseTo(source[0]!, 6);
		expect(out[99]).toBeCloseTo(source[99]!, 6);
		// Wraps back to the start
		expect(out[100]).toBeCloseTo(source[0]!, 6);
		expect(out[200]).toBeCloseTo(source[0]!, 6);
	});

	it('plays once and leaves silence after the source when not looping', () => {
		const out = fillBedSamples(source, 100, 150, 100, { loop: false, gain: 1, fadeSec: 0 });
		expect(out[99]).toBeCloseTo(source[99]!, 6);
		expect(out[100]).toBe(0);
		expect(out[149]).toBe(0);
	});

	it('applies the gain and the edge fades', () => {
		const targetRate = 100;
		const out = fillBedSamples(source, 100, 1000, targetRate, { loop: true, gain: 0.5 });
		const fadeSamples = Math.floor(BED_FADE_SEC * targetRate);
		// First sample is fully faded in from 0; the seam is at full gain × level.
		expect(out[0]).toBe(0);
		expect(out[fadeSamples]).toBeCloseTo(source[fadeSamples]! * 0.5, 6);
		// Last sample fades to nothing.
		expect(out[999]).toBeCloseTo(0, 6);
	});

	it('resamples when the source rate differs', () => {
		const out = fillBedSamples(ramp(4), 4, 8, 8, { loop: true, gain: 1, fadeSec: 0 });
		// 4 samples stretched over 8 → each source sample spans two outputs.
		expect(out[0]).toBeCloseTo(0.25, 6);
		expect(out[1]).toBeCloseTo(0.25, 6);
		expect(out[2]).toBeCloseTo(0.5, 6);
	});

	it('returns silence for empty or nonsensical input', () => {
		expect(fillBedSamples(new Float32Array(0), 100, 10, 100, { loop: true, gain: 1 })).toEqual(
			new Float32Array(10)
		);
		expect(fillBedSamples(source, 100, 0, 100, { loop: true, gain: 1 }).length).toBe(0);
		expect(fillBedSamples(source, 0, 10, 100, { loop: true, gain: 1 })).toEqual(
			new Float32Array(10)
		);
	});
});
