import { describe, expect, it } from 'vitest';
import {
	NUDGE_STEP,
	NUDGE_STEP_LARGE,
	groupNudgeDelta,
	nudgeDeltaFor,
	nudgeLayer,
	nudgeOverlay,
	parseStagePercent,
	placeOverlay
} from './stage-nudge';
import { makeOverlay } from './schema';
import { makeImageOverlay } from './image-overlay';

/**
 * Arrow nudging is a keyboard path onto the same `x`/`y` the drag handlers use,
 * so the things worth pinning are the step sizes and that nothing can be nudged
 * off the stage.
 */
describe('nudgeDeltaFor', () => {
	it('maps the four arrows to a fine step', () => {
		expect(nudgeDeltaFor('ArrowLeft')).toEqual({ dx: -NUDGE_STEP, dy: 0 });
		expect(nudgeDeltaFor('ArrowRight')).toEqual({ dx: NUDGE_STEP, dy: 0 });
		expect(nudgeDeltaFor('ArrowUp')).toEqual({ dx: 0, dy: -NUDGE_STEP });
		expect(nudgeDeltaFor('ArrowDown')).toEqual({ dx: 0, dy: NUDGE_STEP });
	});

	it('goes coarse with shift', () => {
		expect(nudgeDeltaFor('ArrowRight', true)).toEqual({ dx: NUDGE_STEP_LARGE, dy: 0 });
		expect(NUDGE_STEP_LARGE).toBeGreaterThan(NUDGE_STEP * 5);
	});

	it('ignores every other key', () => {
		for (const key of ['a', ' ', 'Delete', 'Backspace', 'Home', 'End', 'Enter']) {
			expect(nudgeDeltaFor(key)).toBeNull();
		}
	});
});

describe('nudgeOverlay', () => {
	it('moves the anchor and leaves everything else alone', () => {
		const overlay = makeOverlay({ text: 'hi', x: 0.5, y: 0.5, size: 0.1 });
		const moved = nudgeOverlay(overlay, { dx: 0.01, dy: -0.02 });
		expect(moved.x).toBeCloseTo(0.51, 6);
		expect(moved.y).toBeCloseTo(0.48, 6);
		expect(moved.text).toBe('hi');
		expect(moved.size).toBe(0.1);
		expect(moved.id).toBe(overlay.id);
	});

	it('clamps at the stage edges instead of escaping', () => {
		const topLeft = makeOverlay({ text: 'hi', x: 0, y: 0 });
		const nudged = nudgeOverlay(topLeft, { dx: -0.2, dy: -0.2 });
		expect(nudged.x).toBe(0);
		expect(nudged.y).toBe(0);

		const bottomRight = makeOverlay({ text: 'hi', x: 1, y: 1 });
		const pushed = nudgeOverlay(bottomRight, { dx: 0.2, dy: 0.2 });
		expect(pushed.x).toBe(1);
		expect(pushed.y).toBe(1);
	});

	it('accumulates across repeated presses', () => {
		let overlay = makeOverlay({ text: 'hi', x: 0.5, y: 0.5 });
		const delta = nudgeDeltaFor('ArrowRight')!;
		for (let i = 0; i < 10; i++) overlay = nudgeOverlay(overlay, delta);
		expect(overlay.x).toBeCloseTo(0.5 + NUDGE_STEP * 10, 6);
	});
});

describe('groupNudgeDelta', () => {
	it('moves a multi-selection with the arrows', () => {
		expect(groupNudgeDelta('ArrowRight', false, false, 2)).toEqual({ dx: NUDGE_STEP, dy: 0 });
		expect(groupNudgeDelta('ArrowUp', true, false, 3)).toEqual({ dx: 0, dy: -NUDGE_STEP_LARGE });
	});

	it('leaves a single object to its own branch', () => {
		expect(groupNudgeDelta('ArrowRight', false, false, 1)).toBeNull();
		expect(groupNudgeDelta('ArrowRight', false, false, 0)).toBeNull();
	});

	it('never steals ⌥ (layer z-order) or non-arrow keys', () => {
		expect(groupNudgeDelta('ArrowUp', false, true, 2)).toBeNull();
		expect(groupNudgeDelta('Delete', false, false, 2)).toBeNull();
		expect(groupNudgeDelta('a', false, false, 2)).toBeNull();
	});
});

describe('nudgeLayer', () => {
	it('moves and clamps a layer like a caption', () => {
		const layer = makeImageOverlay('https://example.com/sticker.png', 1)!;
		expect(layer).not.toBeNull();
		const moved = nudgeLayer(layer, { dx: NUDGE_STEP, dy: -NUDGE_STEP });
		expect(moved.x).toBeCloseTo(layer.x + NUDGE_STEP, 6);
		expect(moved.y).toBeCloseTo(layer.y - NUDGE_STEP, 6);
		expect(moved.src).toBe(layer.src);

		const clamped = nudgeLayer({ ...layer, x: 0, y: 1 }, { dx: -1, dy: 1 });
		expect(clamped.x).toBe(0);
		expect(clamped.y).toBe(1);
	});
});

describe('parseStagePercent', () => {
	it('reads typed percentages into the 0–1 model', () => {
		expect(parseStagePercent('42.5', 0.5)).toBeCloseTo(0.425, 6);
		expect(parseStagePercent('0', 0.5)).toBe(0);
		expect(parseStagePercent('100', 0.5)).toBe(1);
	});

	it('clamps out-of-range input instead of ignoring it', () => {
		expect(parseStagePercent('150', 0.5)).toBe(1);
		expect(parseStagePercent('-20', 0.5)).toBe(0);
	});

	it('keeps the current value for junk and empty input', () => {
		expect(parseStagePercent('', 0.37)).toBe(0.37);
		expect(parseStagePercent('abc', 0.37)).toBe(0.37);
		expect(parseStagePercent(null, 0.37)).toBe(0.37);
		expect(parseStagePercent(undefined, 0.37)).toBe(0.37);
		expect(parseStagePercent(Number.NaN, 0.37)).toBe(0.37);
	});
});

describe('placeOverlay', () => {
	it('moves the anchor exactly and keeps the rest of the caption', () => {
		const overlay = makeOverlay({ text: 'hi', x: 0.5, y: 0.5, size: 0.1, startMs: 0, endMs: 900 });
		const placed = placeOverlay(overlay, 0.2, 0.8);
		expect(placed.x).toBeCloseTo(0.2, 6);
		expect(placed.y).toBeCloseTo(0.8, 6);
		expect(placed.text).toBe('hi');
		expect(placed.size).toBe(0.1);
		expect(placed.endMs).toBe(900);
	});

	it('clamps a point outside the stage', () => {
		const overlay = makeOverlay({ text: 'hi', x: 0.5, y: 0.5 });
		const placed = placeOverlay(overlay, -1, 2);
		expect(placed.x).toBe(0);
		expect(placed.y).toBe(1);
	});
});
