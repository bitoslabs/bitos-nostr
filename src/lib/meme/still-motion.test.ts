import { describe, expect, it } from 'vitest';
import {
	STILL_MOTION_PAN,
	STILL_MOTION_ZOOM,
	composeStillMotion,
	easeStillMotion,
	stillMotionAt,
	stillMotionOf
} from './still-motion';

/**
 * Ken Burns is judged on two things: does it move at all, and does it move
 * smoothly from a clean start to a clean end. Both are pinned here, plus the
 * composition rule — the creator's crop must survive the move.
 */
describe('stillMotionOf', () => {
	it('accepts the known presets and rejects anything else', () => {
		expect(stillMotionOf('zoom-in')).toBe('zoom-in');
		expect(stillMotionOf('pan-right')).toBe('pan-right');
		expect(stillMotionOf('spin')).toBe('none');
		expect(stillMotionOf(undefined)).toBe('none');
		expect(stillMotionOf(42)).toBe('none');
	});
});

describe('easeStillMotion', () => {
	it('starts and ends where it should, monotonically', () => {
		expect(easeStillMotion(0)).toBe(0);
		expect(easeStillMotion(1)).toBe(1);
		expect(easeStillMotion(-1)).toBe(0);
		expect(easeStillMotion(2)).toBe(1);
		let previous = -1;
		for (let i = 0; i <= 10; i++) {
			const value = easeStillMotion(i / 10);
			expect(value).toBeGreaterThanOrEqual(previous);
			previous = value;
		}
	});

	it('eases in and out rather than running linear', () => {
		// Smoothstep is below linear for the first half and above it after.
		expect(easeStillMotion(0.25)).toBeLessThan(0.25);
		expect(easeStillMotion(0.75)).toBeGreaterThan(0.75);
	});
});

describe('stillMotionAt', () => {
	it('does nothing for the none preset', () => {
		expect(stillMotionAt('none', 0.5)).toEqual({ scale: 1, x: 0, y: 0 });
	});

	it('pushes in from 1 to 1+zoom', () => {
		expect(stillMotionAt('zoom-in', 0).scale).toBe(1);
		expect(stillMotionAt('zoom-in', 1).scale).toBeCloseTo(1 + STILL_MOTION_ZOOM, 6);
		// Mid-clip it is already most of the way there (eased).
		expect(stillMotionAt('zoom-in', 0.5).scale).toBeCloseTo(1 + STILL_MOTION_ZOOM / 2, 6);
	});

	it('pulls out from 1+zoom to 1', () => {
		expect(stillMotionAt('zoom-out', 0).scale).toBeCloseTo(1 + STILL_MOTION_ZOOM, 6);
		expect(stillMotionAt('zoom-out', 1).scale).toBeCloseTo(1, 6);
	});

	it('pans symmetrically without drifting off the frame', () => {
		const left = stillMotionAt('pan-left', 0);
		const leftEnd = stillMotionAt('pan-left', 1);
		expect(Math.sign(left.x)).toBe(-Math.sign(leftEnd.x));
		expect(Math.abs(left.x)).toBeLessThanOrEqual(STILL_MOTION_PAN / 2 + 1e-9);
		// Panning keeps a small zoom so edges never show.
		expect(left.scale).toBeGreaterThan(1);

		const right = stillMotionAt('pan-right', 0);
		expect(right.x).toBeCloseTo(-left.x, 6);
	});
});

describe('composeStillMotion', () => {
	it("keeps the creator's framing and multiplies the move in", () => {
		const base = { scale: 1.4, x: 0.1, y: -0.05 };
		const moved = composeStillMotion(base, { scale: 1.06, x: 0.02, y: 0 });
		expect(moved.scale).toBeCloseTo(1.4 * 1.06, 6);
		expect(moved.x).toBeCloseTo(0.12, 6);
		expect(moved.y).toBeCloseTo(-0.05, 6);
	});

	it('is a no-op for a still motion', () => {
		const base = { scale: 1.2, x: 0.03, y: 0.04 };
		expect(composeStillMotion(base, { scale: 1, x: 0, y: 0 })).toEqual(base);
	});
});
