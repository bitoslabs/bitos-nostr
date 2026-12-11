import { describe, expect, it, vi } from 'vitest';
import {
	clipExportSec,
	clipExportWindows,
	clipIndexAtTimeline,
	clipsDuration,
	clipsExportDurationSec,
	projectMediaWindowThroughClips,
	retimeCuesToClips,
	sourceTimeAt,
	timelineTimeAt,
	type VideoClip
} from './video-clips';
import type { SpeedWindow } from './speed-track';

vi.stubGlobal('crypto', { randomUUID: () => Math.random().toString(36).slice(2) });

function clip(startSec: number, endSec: number): VideoClip {
	return { id: `${startSec}-${endSec}`, startSec, endSec };
}

describe('sourceTimeAt / timelineTimeAt', () => {
	const clips = [clip(1, 3), clip(6, 8)];

	it('round-trips a timestamp inside the first clip', () => {
		expect(sourceTimeAt(clips, 1.5)).toEqual({ clipIndex: 0, sourceSec: 2.5 });
		expect(timelineTimeAt(clips, 2.5)).toBeCloseTo(1.5);
	});

	it('maps the second clip after the first one ends', () => {
		expect(sourceTimeAt(clips, 2.5)).toEqual({ clipIndex: 1, sourceSec: 6.5 });
		expect(timelineTimeAt(clips, 6.5)).toBeCloseTo(2.5);
	});

	it('parks source seconds deleted by the cut on the next clip start', () => {
		// 4s lives in the removed 3–6s range: the next clip starts at timeline 2.
		expect(timelineTimeAt(clips, 4)).toBe(2);
	});

	it('maps reordered sequences by list order, not source order', () => {
		const flipped = [clip(6, 8), clip(1, 3)];
		expect(timelineTimeAt(flipped, 7)).toBeCloseTo(1);
		expect(timelineTimeAt(flipped, 2)).toBeCloseTo(3);
		expect(clipIndexAtTimeline(flipped, 0.5)).toBe(0);
		expect(clipIndexAtTimeline(flipped, 2.5)).toBe(1);
		// Past the last clip clamps to the last one (the preview loops there).
		expect(clipIndexAtTimeline(flipped, 99)).toBe(1);
	});

	it('clamps past the sequence end to the total duration', () => {
		expect(timelineTimeAt(clips, 99)).toBeCloseTo(clipsDuration(clips));
	});
});

describe('clip export windows', () => {
	it('drops slivers and clamps to the source length', () => {
		expect(clipExportWindows([clip(1, 3), clip(3, 3.01), clip(6, 12)], 10)).toEqual([
			{ startSec: 1, endSec: 3 },
			{ startSec: 6, endSec: 10 }
		]);
	});

	it('keeps the reordered sequence order', () => {
		expect(clipExportWindows([clip(6, 8), clip(1, 3)], 10)).toEqual([
			{ startSec: 6, endSec: 8 },
			{ startSec: 1, endSec: 3 }
		]);
	});
});

describe('clip export clock', () => {
	const clips = [clip(1, 3), clip(6, 8)];

	it('places a cut-out second nowhere', () => {
		expect(clipExportSec(clips, [], 1, 4)).toBeNull();
		expect(clipExportSec(clips, [], 1, 0.5)).toBeNull();
		expect(clipExportSec(clips, [], 1, 9)).toBeNull();
	});

	it('concatenates windows and honours reorder', () => {
		expect(clipExportSec(clips, [], 1, 2)).toBeCloseTo(1);
		expect(clipExportSec(clips, [], 1, 7)).toBeCloseTo(3);
		// Reordered: the 6–8s window plays first.
		const flipped = [clip(6, 8), clip(1, 3)];
		expect(clipExportSec(flipped, [], 1, 6.5)).toBeCloseTo(0.5);
		// The 1–3s window now plays after the whole 6–8s one (2s) + 1s into it.
		expect(clipExportSec(flipped, [], 1, 2)).toBeCloseTo(3);
	});

	it('splits the base playback rate across the sequence', () => {
		expect(clipExportSec(clips, [], 2, 2)).toBeCloseTo(0.5);
		expect(clipExportSec(clips, [], 2, 7)).toBeCloseTo(1.5);
		expect(clipsExportDurationSec(clips, [], 2)).toBeCloseTo(2);
	});

	it('integrates a speed ramp inside a window, not from zero', () => {
		const ramp: SpeedWindow[] = [{ startMs: 1000, endMs: 3000, rate: 2 }];
		// 1–3s plays at 2× → 1s of export; the ramp below the window start
		// must not be counted twice.
		expect(clipsExportDurationSec([clip(1, 3)], ramp, 1)).toBeCloseTo(1);
		// 2s sits halfway through the ramped window → 0.5s of export.
		expect(clipExportSec([clip(1, 3)], ramp, 1, 2)).toBeCloseTo(0.5);
	});

	it('retimes cues and drops the ones inside a cut', () => {
		const cues = [
			{ id: 'a', atMs: 2000 },
			{ id: 'b', atMs: 4500 },
			{ id: 'c', atMs: 7000 }
		];
		expect(retimeCuesToClips(cues, clips).map((c) => [c.id, c.atMs])).toEqual([
			['a', 1000],
			['c', 3000]
		]);
	});
});

describe('ruler projection', () => {
	const clips = [clip(1, 3), clip(6, 8)];

	it('moves a media window to where it plays', () => {
		expect(projectMediaWindowThroughClips({ startMs: 1000, endMs: 2500 }, clips, 8000)).toEqual({
			startMs: 0,
			endMs: 1500
		});
		// Second clip starts at export 2s; source 6.5s plays at 2.5s.
		expect(projectMediaWindowThroughClips({ startMs: 6500, endMs: 7000 }, clips, 8000)).toEqual({
			startMs: 2500,
			endMs: 3000
		});
	});

	it('drops a window that was cut away', () => {
		expect(projectMediaWindowThroughClips({ startMs: 3500, endMs: 5500 }, clips, 8000)).toBeNull();
	});

	it('stretches an untimed window over the whole sequence', () => {
		expect(projectMediaWindowThroughClips({}, clips, 8000)).toEqual({ startMs: 0, endMs: 4000 });
	});
});
