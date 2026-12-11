import { describe, expect, it } from 'vitest';
import { SNAP_RADIUS, snapToCenter, snapToStageCenter } from './stage-snap';

describe('snapToCenter', () => {
	it('locks a near-center value to exactly 0.5', () => {
		expect(snapToCenter(0.5)).toEqual({ value: 0.5, snapped: true });
		expect(snapToCenter(0.5 + SNAP_RADIUS)).toEqual({ value: 0.5, snapped: true });
		expect(snapToCenter(0.5 - SNAP_RADIUS)).toEqual({ value: 0.5, snapped: true });
	});

	it('leaves values outside the radius alone', () => {
		expect(snapToCenter(0.5 + SNAP_RADIUS + 0.001)).toEqual({
			value: 0.5 + SNAP_RADIUS + 0.001,
			snapped: false
		});
		expect(snapToCenter(0.2)).toEqual({ value: 0.2, snapped: false });
	});

	it('clamps to the stage bounds', () => {
		expect(snapToCenter(-0.4)).toEqual({ value: 0, snapped: false });
		expect(snapToCenter(1.4)).toEqual({ value: 1, snapped: false });
	});

	it('treats a non-finite axis as the center without claiming a snap', () => {
		expect(snapToCenter(Number.NaN)).toEqual({ value: 0.5, snapped: false });
	});
});

describe('snapToStageCenter', () => {
	it('snaps each axis independently', () => {
		const result = snapToStageCenter(0.503, 0.2);
		expect(result.x).toEqual({ value: 0.5, snapped: true });
		expect(result.y).toEqual({ value: 0.2, snapped: false });
	});
});
