import { describe, expect, it, vi } from 'vitest';
import {
	clipExportSec,
	clipExportWindows,
	clipIndexAtTimeline,
	clipsDuration,
	clipsExportDurationSec,
	dipCoverageAt,
	dissolveCoverageAt,
	makeVideoClip,
	MAX_DIP_SEC,
	MAX_DISSOLVE_SEC,
	normalizeDissolveSec,
	MAX_FREEZE_SEC,
	normalizeDipSec,
	normalizeFreezeSec,
	projectMediaWindowThroughClips,
	retimeCuesToClips,
	sourceTimeAt,
	timelineTimeAt,
	type VideoClip
} from './video-clips';
import type { SpeedWindow } from './speed-track';
import { sequenceWindows } from './render';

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

describe('freeze frame (clip hold)', () => {
	const frozen = (start: number, end: number, freezeSec?: number): VideoClip => {
		const c = clip(start, end);
		if (freezeSec !== undefined) c.freezeSec = freezeSec;
		return c;
	};

	it('normalizes the hold length and drops meaningless values', () => {
		expect(makeVideoClip(1, 2, 3)?.freezeSec).toBe(3);
		expect(makeVideoClip(1, 2, 0)?.freezeSec).toBeUndefined();
		expect(makeVideoClip(1, 2, -2)?.freezeSec).toBeUndefined();
		expect(makeVideoClip(1, 2, Number.NaN)?.freezeSec).toBeUndefined();
		expect(makeVideoClip(1, 2, 99)?.freezeSec).toBe(MAX_FREEZE_SEC);
		expect(normalizeFreezeSec('2.5')).toBe(2.5);
		expect(normalizeFreezeSec(undefined)).toBe(0);
	});

	it('adds the hold to the export duration', () => {
		expect(clipsExportDurationSec([frozen(1, 3, 2)], [], 1)).toBe(4);
		expect(clipsExportDurationSec([frozen(1, 3, 2), frozen(4, 5)], [], 1)).toBe(5);
		// Speed ramps still apply to the source window, not the hold.
		expect(clipsExportDurationSec([frozen(0, 2, 1.5)], [], 2)).toBeCloseTo(2.5, 6);
	});

	it('parks the playhead on the held frame instead of spilling into the next clip', () => {
		const clips = [frozen(0, 1, 2), frozen(3, 4)];
		expect(sourceTimeAt(clips, 0.5)).toEqual({ clipIndex: 0, sourceSec: 0.5 });
		expect(sourceTimeAt(clips, 2.5)).toEqual({ clipIndex: 0, sourceSec: 1 });
		expect(sourceTimeAt(clips, 3.5)).toEqual({ clipIndex: 1, sourceSec: 3.5 });
		expect(clipIndexAtTimeline(clips, 2.5)).toBe(0);
		expect(clipIndexAtTimeline(clips, 3.5)).toBe(1);
		// The clip's own last second begins the hold, not the next clip.
		expect(timelineTimeAt(clips, 1)).toBe(1);
	});

	it('hands the hold to the recorder alongside its window', () => {
		const windows = clipExportWindows([frozen(0, 2, 1.5), frozen(5, 6)], 10);
		expect(windows).toEqual([
			{ startSec: 0, endSec: 2, freezeSec: 1.5 },
			{ startSec: 5, endSec: 6 }
		]);
	});

	it('moves later cues by the hold length', () => {
		const clips = [frozen(0, 1, 2), frozen(3, 4)];
		// A cue on the second clip plays 2s later than it would without the hold.
		expect(clipExportSec(clips, [], 1, 3.5)).toBeCloseTo(3.5, 6);
		const retimed = retimeCuesToClips([{ atMs: 3500 }, { atMs: 500 }], clips, [], 1);
		expect(retimed.map((c) => c.atMs)).toEqual([3500, 500]);
	});

	it('shifts the timeline ruler (bars) past the hold', () => {
		const clips = [frozen(0, 1, 2), frozen(3, 4)];
		const projected = projectMediaWindowThroughClips({ startMs: 3500, endMs: 4000 }, clips, 4000)!;
		expect(projected.startMs).toBe(3500);
		expect(projected.endMs).toBe(4000);
	});
});

describe('sequenceWindows sanitizing', () => {
	it('keeps the freeze while clamping the window', () => {
		const windows = sequenceWindows(
			[
				{ startSec: -1, endSec: 2, freezeSec: 1.5 },
				{ startSec: 3, endSec: 9, freezeSec: 0 },
				{ startSec: 4, endSec: 4.01 }
			],
			5
		);
		// Start clamped to 0, end clamped to the source length, hold preserved;
		// a zero hold is dropped from the object; a sub-0.05s window is dropped.
		expect(windows).toEqual([
			{ startSec: 0, endSec: 2, freezeSec: 1.5 },
			{ startSec: 3, endSec: 5 }
		]);
	});
});

describe('dip transition', () => {
	const dipped = (
		start: number,
		end: number,
		dipSec?: number,
		to?: 'black' | 'white'
	): VideoClip => {
		const c = clip(start, end);
		if (dipSec !== undefined) c.dipSec = dipSec;
		if (to) c.dipTo = to;
		return c;
	};

	it('ramps the cover from full to zero over the dip', () => {
		const c = dipped(0, 4, 1);
		expect(dipCoverageAt(c, 0)).toBeCloseTo(1, 6);
		expect(dipCoverageAt(c, 0.5)).toBeCloseTo(0.25, 6); // ease-out, half way
		expect(dipCoverageAt(c, 1)).toBe(0);
		expect(dipCoverageAt(c, 3)).toBe(0);
		expect(dipCoverageAt(dipped(0, 4), 0)).toBe(0);
	});

	it('starts the ramp at the CLIP start, not the source start', () => {
		const c = dipped(5, 9, 1);
		expect(dipCoverageAt(c, 5)).toBeCloseTo(1, 6);
		expect(dipCoverageAt(c, 6)).toBe(0);
	});

	it('does not change the export length (it overlaps the picture)', () => {
		expect(clipsExportDurationSec([dipped(0, 2, 1), dipped(2, 4, 1)], [], 1)).toBe(4);
	});

	it('hands the dip to the recorder with its colour', () => {
		const windows = clipExportWindows([dipped(0, 2, 0.5, 'white'), dipped(2, 4)], 10);
		expect(windows[0]).toEqual({ startSec: 0, endSec: 2, dipSec: 0.5, dipTo: 'white' });
		expect(windows[1]).toEqual({ startSec: 2, endSec: 4 });
	});

	it('keeps and clamps the dip while sanitizing windows', () => {
		const windows = sequenceWindows([{ startSec: 0, endSec: 0.4, dipSec: 1 }], 10)!;
		// A dip longer than its own window is clamped to the window length.
		expect(windows[0]).toMatchObject({ dipSec: 0.4, dipTo: 'black' });
	});

	it('normalizes the dip length tolerantly', () => {
		expect(normalizeDipSec('0.5')).toBe(0.5);
		expect(normalizeDipSec(0)).toBe(0);
		expect(normalizeDipSec(-1)).toBe(0);
		expect(normalizeDipSec(Number.NaN)).toBe(0);
		expect(normalizeDipSec(99)).toBe(MAX_DIP_SEC);
		expect(makeVideoClip(0, 2, 0, { sec: 0.5 })?.dipSec).toBe(0.5);
		expect(makeVideoClip(0, 2, 0, { sec: 9 })?.dipSec).toBe(2); // clamped to the clip
	});
});

describe('cross-dissolve', () => {
	const dissolved = (start: number, end: number, dissolveSec?: number): VideoClip => {
		const c = clip(start, end);
		if (dissolveSec !== undefined) c.dissolveSec = dissolveSec;
		return c;
	};

	it('ramps the incoming picture linearly from 0 to 1', () => {
		const c = dissolved(2, 4, 0.5);
		expect(dissolveCoverageAt(c, 2)).toBe(0);
		expect(dissolveCoverageAt(c, 2.25)).toBeCloseTo(0.5, 6);
		expect(dissolveCoverageAt(c, 2.5)).toBe(1);
		expect(dissolveCoverageAt(c, 3.9)).toBe(1);
		expect(dissolveCoverageAt(dissolved(2, 4), 2.25)).toBe(0);
	});

	it('does not change the export length (the tail overlaps)', () => {
		expect(clipsExportDurationSec([dissolved(0, 2, 0.5), dissolved(2, 4, 0.5)], [], 1)).toBe(4);
	});

	it('hands the dissolve to the recorder', () => {
		const windows = clipExportWindows([dissolved(0, 2), dissolved(2, 4, 0.5)], 10);
		expect(windows).toEqual([
			{ startSec: 0, endSec: 2 },
			{ startSec: 2, endSec: 4, dissolveSec: 0.5 }
		]);
		// Sanitizing keeps it (and clamps it to the window).
		const sanitized = sequenceWindows([{ startSec: 0, endSec: 0.4, dissolveSec: 1 }], 10)!;
		expect(sanitized[0]).toMatchObject({ dissolveSec: 0.4 });
	});

	it('normalizes the length tolerantly', () => {
		expect(normalizeDissolveSec('0.5')).toBe(0.5);
		expect(normalizeDissolveSec(0)).toBe(0);
		expect(normalizeDissolveSec(-3)).toBe(0);
		expect(normalizeDissolveSec(Number.NaN)).toBe(0);
		expect(normalizeDissolveSec(99)).toBe(MAX_DISSOLVE_SEC);
		expect(makeVideoClip(0, 2, 0, { dissolve: 0.5 })?.dissolveSec).toBe(0.5);
		expect(makeVideoClip(0, 2, 0, { dissolve: 9 })?.dissolveSec).toBe(2); // clamped to the clip
	});
});
