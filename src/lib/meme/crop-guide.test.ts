import { describe, expect, it } from 'vitest';
import { CROP_GUIDES, captionsOutsideCrop, cropGuidesFor, cropRectFor } from './crop-guide';

/**
 * A meme is captioned to the edges, so these rectangles decide whether a line
 * survives a feed re-frame. The maths is small but easy to get backwards
 * (which axis gets cropped), so all four stage/crop orientations are pinned.
 */
describe('cropRectFor', () => {
	it('keeps full height and crops the sides when the stage is wider', () => {
		// 16:9 stage, square crop → 9/16 of the width survives.
		const rect = cropRectFor(1600, 900, 1);
		expect(rect.height).toBe(1);
		expect(rect.width).toBeCloseTo(9 / 16, 6);
		expect(rect.left).toBeCloseTo((1 - 9 / 16) / 2, 6);
		expect(rect.top).toBe(0);
	});

	it('keeps full width and crops top/bottom when the stage is taller', () => {
		// 9:16 stage, square crop → 9/16 of the height survives.
		const rect = cropRectFor(1080, 1920, 1);
		expect(rect.width).toBe(1);
		expect(rect.height).toBeCloseTo(9 / 16, 6);
		expect(rect.top).toBeCloseTo((1 - 9 / 16) / 2, 6);
		expect(rect.left).toBe(0);
	});

	it('is a no-op when the stage already has the crop aspect', () => {
		const rect = cropRectFor(1080, 1080, 1);
		expect(rect).toEqual({ left: 0, top: 0, width: 1, height: 1 });
	});

	it('handles a 4:5 crop of a 9:16 artboard', () => {
		// Squares are wider than 4:5, so the 4:5 crop is the gentler one.
		const square = cropRectFor(1080, 1920, 1);
		const feed = cropRectFor(1080, 1920, 4 / 5);
		expect(feed.height).toBeGreaterThan(square.height);
		expect(feed.height).toBeCloseTo(0.5625 / 0.8, 6);
	});

	it('returns the whole stage for unusable input', () => {
		for (const bad of [
			cropRectFor(0, 100, 1),
			cropRectFor(100, 0, 1),
			cropRectFor(100, 100, 0),
			cropRectFor(Number.NaN, 100, 1)
		]) {
			expect(bad).toEqual({ left: 0, top: 0, width: 1, height: 1 });
		}
	});
});

describe('cropGuidesFor', () => {
	it('returns one rect per guide, labelled, all inside the stage', () => {
		const guides = cropGuidesFor(1080, 1920);
		expect(guides.map((g) => g.id)).toEqual(CROP_GUIDES.map((g) => g.id));
		for (const guide of guides) {
			expect(guide.label.length).toBeGreaterThan(0);
			expect(guide.left).toBeGreaterThanOrEqual(0);
			expect(guide.top).toBeGreaterThanOrEqual(0);
			expect(guide.left + guide.width).toBeLessThanOrEqual(1.000001);
			expect(guide.top + guide.height).toBeLessThanOrEqual(1.000001);
		}
	});
});

describe('captionsOutsideCrop', () => {
	// The 4:5 window on a 9:16 artboard: full width, 70.3% of the height.
	const feed = cropRectFor(1080, 1920, 4 / 5);

	it('counts a caption anchored in the cut band', () => {
		expect(captionsOutsideCrop([{ x: 0.5, y: 0.05 }], feed)).toBe(1);
		expect(captionsOutsideCrop([{ x: 0.5, y: 0.95 }], feed)).toBe(1);
	});

	it('leaves captions inside the window alone', () => {
		expect(
			captionsOutsideCrop(
				[
					{ x: 0.5, y: 0.5 },
					{ x: 0.5, y: 0.2 }
				],
				feed
			)
		).toBe(0);
	});

	it('forgives an anchor within the tolerance of the edge', () => {
		const edge = feed.top;
		expect(captionsOutsideCrop([{ x: 0.5, y: edge - 0.01 }], feed)).toBe(0);
		expect(captionsOutsideCrop([{ x: 0.5, y: edge - 0.05 }], feed)).toBe(1);
	});

	it('counts across a mixed set', () => {
		const mixed = [
			{ x: 0.5, y: 0.05 },
			{ x: 0.5, y: 0.5 },
			{ x: 0.5, y: 0.95 },
			{ x: 0.5, y: 0.3 }
		];
		expect(captionsOutsideCrop(mixed, feed)).toBe(2);
	});
});
