import { describe, expect, it } from 'vitest';
import {
	DEFAULT_FPS,
	formatShortDuration,
	formatTimecode,
	frameDurationSec,
	normalizeFps,
	snapToFrame,
	stepFrames
} from './timecode';

describe('normalizeFps', () => {
	it('falls back to the export default when the setting is absent or junk', () => {
		expect(normalizeFps(undefined)).toBe(DEFAULT_FPS);
		expect(normalizeFps(null)).toBe(DEFAULT_FPS);
		expect(normalizeFps(0)).toBe(DEFAULT_FPS);
		expect(normalizeFps(-30)).toBe(DEFAULT_FPS);
		expect(normalizeFps(Number.NaN)).toBe(DEFAULT_FPS);
		expect(normalizeFps(Number.POSITIVE_INFINITY)).toBe(DEFAULT_FPS);
	});

	it('keeps real rates and clamps the absurd', () => {
		expect(normalizeFps(24)).toBe(24);
		expect(normalizeFps(29.97)).toBe(30); // rounded, not fractional
		expect(normalizeFps(1)).toBe(1);
		expect(normalizeFps(1000)).toBe(120);
	});
});

describe('formatTimecode', () => {
	it('renders mm:ss.ff with frames inside the second', () => {
		expect(formatTimecode(0)).toBe('00:00.00');
		expect(formatTimecode(1 / 30, 30)).toBe('00:00.01');
		// 65.5s = 1965 frames at 30fps → 65s + 15 frames
		expect(formatTimecode(65.5, 30)).toBe('01:05.15');
		expect(formatTimecode(59.9667, 30)).toBe('00:59.29');
	});

	it('rounds to the nearest frame instead of truncating', () => {
		// 1.999s is 59.97 frames — one frame past 2s, not 1s 29f.
		expect(formatTimecode(1.999, 30)).toBe('00:02.00');
		expect(formatTimecode(1.95, 30)).toBe('00:01.29');
	});

	it('treats negatives and NaN as zero', () => {
		expect(formatTimecode(-4)).toBe('00:00.00');
		expect(formatTimecode(Number.NaN)).toBe('00:00.00');
	});

	it('honours the export fps grid', () => {
		expect(formatTimecode(0.5, 24)).toBe('00:00.12');
		expect(formatTimecode(0.5, 15)).toBe('00:00.08');
	});
});

describe('snapToFrame', () => {
	it('lands on the nearest frame boundary', () => {
		expect(snapToFrame(1.01, 30)).toBeCloseTo(1, 6);
		expect(snapToFrame(1.02, 30)).toBeCloseTo(31 / 30, 6);
		expect(snapToFrame(0.99, 30)).toBeCloseTo(1, 6);
	});

	it('is idempotent on a boundary', () => {
		const snapped = snapToFrame(7.3, 24);
		expect(snapToFrame(snapped, 24)).toBeCloseTo(snapped, 9);
	});
});

describe('stepFrames', () => {
	it('moves exactly one frame and stays on the grid', () => {
		expect(stepFrames(1, 1, 30)).toBeCloseTo(31 / 30, 9);
		expect(stepFrames(1, -1, 30)).toBeCloseTo(29 / 30, 9);
	});

	it('snaps a mid-frame scrub before stepping (no drift)', () => {
		// 1.004 is not a boundary; one step back must reach frame 29, not 28.
		expect(stepFrames(1.004, -1, 30)).toBeCloseTo(29 / 30, 9);
	});

	it('clamps at zero', () => {
		expect(stepFrames(0, -1, 30)).toBe(0);
		expect(stepFrames(0.01, -5, 30)).toBe(0);
	});

	it('supports multi-frame jumps (10-frame nudge)', () => {
		expect(stepFrames(1, 10, 30)).toBeCloseTo(40 / 30, 9);
	});
});

describe('frameDurationSec', () => {
	it('is 1/fps, and never zero', () => {
		expect(frameDurationSec(30)).toBeCloseTo(1 / 30, 9);
		expect(frameDurationSec(undefined)).toBeCloseTo(1 / DEFAULT_FPS, 9);
		expect(frameDurationSec(0)).toBeGreaterThan(0);
	});
});

describe('formatShortDuration', () => {
	it('keeps one decimal under a minute and m:ss above', () => {
		expect(formatShortDuration(3.44)).toBe('3.4s');
		expect(formatShortDuration(0)).toBe('0.0s');
		expect(formatShortDuration(65)).toBe('1:05');
		expect(formatShortDuration(Number.NaN)).toBe('0.0s');
	});
});
