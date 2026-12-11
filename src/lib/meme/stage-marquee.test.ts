import { describe, expect, it } from 'vitest';
import { MARQUEE_MIN_SIZE, normalizeRect, pointInRect, rectContainsBox } from './stage-marquee';

describe('normalizeRect', () => {
	it('normalizes any drag direction', () => {
		expect(normalizeRect({ x0: 0.8, y0: 0.7, x1: 0.2, y1: 0.3 })).toEqual({
			minX: 0.2,
			maxX: 0.8,
			minY: 0.3,
			maxY: 0.7,
			tiny: false
		});
	});

	it('flags a click as tiny', () => {
		expect(normalizeRect({ x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 }).tiny).toBe(true);
		expect(
			normalizeRect({
				x0: 0.5,
				y0: 0.5,
				x1: 0.5 + MARQUEE_MIN_SIZE / 2,
				y1: 0.5 + MARQUEE_MIN_SIZE / 2
			}).tiny
		).toBe(true);
	});

	it('treats a wide, short drag as a real drag', () => {
		expect(normalizeRect({ x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.505 }).tiny).toBe(false);
	});
});

describe('pointInRect', () => {
	const rect = normalizeRect({ x0: 0.2, y0: 0.3, x1: 0.8, y1: 0.7 });

	it('includes centers on the edges', () => {
		expect(pointInRect(0.2, 0.3, rect)).toBe(true);
		expect(pointInRect(0.8, 0.7, rect)).toBe(true);
		expect(pointInRect(0.5, 0.5, rect)).toBe(true);
	});

	it('excludes centers outside', () => {
		expect(pointInRect(0.1, 0.5, rect)).toBe(false);
		expect(pointInRect(0.5, 0.9, rect)).toBe(false);
	});
});

describe('rectContainsBox', () => {
	const rect = normalizeRect({ x0: 0.2, y0: 0.3, x1: 0.8, y1: 0.7 });

	it('picks a drawing fully inside the marquee', () => {
		expect(rectContainsBox(rect, { minX: 0.3, minY: 0.4, maxX: 0.6, maxY: 0.5 })).toBe(true);
		// Touching the marquee edges still counts.
		expect(rectContainsBox(rect, { minX: 0.2, minY: 0.3, maxX: 0.8, maxY: 0.7 })).toBe(true);
	});

	it('ignores a drawing the marquee only crosses', () => {
		expect(rectContainsBox(rect, { minX: 0.1, minY: 0.4, maxX: 0.6, maxY: 0.5 })).toBe(false);
		expect(rectContainsBox(rect, { minX: 0.3, minY: 0.6, maxX: 0.6, maxY: 0.9 })).toBe(false);
	});
});
