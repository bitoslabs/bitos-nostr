import { describe, expect, it, vi } from 'vitest';
import { clipsDuration, sourceTimeAt, timelineTimeAt, type VideoClip } from './video-clips';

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

	it('clamps past the sequence end to the total duration', () => {
		expect(timelineTimeAt(clips, 99)).toBeCloseTo(clipsDuration(clips));
	});
});
