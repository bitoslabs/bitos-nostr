import { describe, expect, it } from 'vitest';
import {
	defaultZoomWindow,
	panWindow,
	peaksFromSamples,
	playedFraction,
	trimViewWindow,
	zoomWindowAt
} from './waveform';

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

describe('defaultZoomWindow', () => {
	it('fits a short trim with margin', () => {
		expect(defaultZoomWindow(120, 40, 41.5)).toEqual({ start: 39.75, end: 41.75 });
	});

	it('opens a readable slice when the trim covers the whole sound', () => {
		const view = defaultZoomWindow(120, 0, 120);
		expect(view.end - view.start).toBeCloseTo(12, 5);
		expect(view.start).toBeCloseTo(54, 5); // centered on the trim's middle
	});

	it('stays inside a very short sound', () => {
		const view = defaultZoomWindow(0.3, 0, 0.3);
		expect(view.start).toBe(0);
		expect(view.end).toBeCloseTo(0.3, 5);
	});
});

describe('panWindow', () => {
	it('shifts the window and keeps its span', () => {
		const moved = panWindow({ start: 10, end: 12 }, 3, 30);
		expect(moved.start).toBe(13);
		expect(moved.end).toBe(15);
	});

	it('clamps at both ends of the sound', () => {
		expect(panWindow({ start: 10, end: 12 }, -50, 30)).toEqual({ start: 0, end: 2 });
		expect(panWindow({ start: 10, end: 12 }, 50, 30)).toEqual({ start: 28, end: 30 });
	});

	it('never grows the window past the sound', () => {
		const view = panWindow({ start: 0, end: 100 }, 10, 30);
		expect(view).toEqual({ start: 0, end: 30 });
	});
});

describe('zoomWindowAt', () => {
	it('keeps the cursor anchored while zooming in', () => {
		const view = { start: 0, end: 20 };
		const zoomed = zoomWindowAt(view, 5, 0.5, 60);
		// cursor was at 25% of the span → stays at 25% of the new 10s window
		expect(zoomed.end - zoomed.start).toBeCloseTo(10, 5);
		expect(zoomed.start).toBeCloseTo(2.5, 5);
	});

	it('clamps to the sound and the minimum span', () => {
		expect(zoomWindowAt({ start: 0, end: 20 }, 0, 0.01, 20)).toEqual({ start: 0, end: 0.25 });
		const wide = zoomWindowAt({ start: 10, end: 12 }, 11, 100, 20);
		expect(wide).toEqual({ start: 0, end: 20 });
	});
});
