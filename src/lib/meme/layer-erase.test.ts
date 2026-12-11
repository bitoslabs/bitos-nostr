import { describe, expect, it } from 'vitest';
import {
	DEFAULT_ERASE_RADIUS,
	MAX_ERASE_RADIUS,
	MAX_ERASE_STROKES,
	addEraseStroke,
	eraseDigest,
	erasePointToImage,
	eraseRadiusToImage,
	normalizeErase,
	paintEraseMask,
	removeLastEraseStroke,
	type LayerEraseStroke
} from './layer-erase';

function recordedContext() {
	const calls: string[] = [];
	const state = {
		globalCompositeOperation: 'source-over',
		strokeStyle: '',
		fillStyle: '',
		lineWidth: 1,
		lineCap: 'butt',
		lineJoin: 'miter'
	};
	const ctx = {
		get globalCompositeOperation() {
			return state.globalCompositeOperation;
		},
		set globalCompositeOperation(value: string) {
			state.globalCompositeOperation = value;
			calls.push(`op ${value}`);
		},
		strokeStyle: '',
		fillStyle: '',
		lineWidth: 1,
		lineCap: 'butt',
		lineJoin: 'miter',
		save: () => calls.push('save'),
		restore: () => calls.push('restore'),
		beginPath: () => calls.push('beginPath'),
		moveTo: (x: number, y: number) => calls.push(`moveTo ${round(x)} ${round(y)}`),
		lineTo: (x: number, y: number) => calls.push(`lineTo ${round(x)} ${round(y)}`),
		arc: (x: number, y: number, r: number) => calls.push(`arc ${round(x)} ${round(y)} ${round(r)}`),
		fill: () => calls.push('fill'),
		stroke: () => calls.push(`stroke ${round(ctx.lineWidth)}`)
	};
	return { ctx, calls };
}

function round(value: number): number {
	return Math.round(value * 1000) / 1000;
}

describe('normalizeErase', () => {
	it('keeps valid strokes, rounds coordinates and clamps the radius', () => {
		const strokes = normalizeErase([
			{
				r: 0.05,
				points: [
					[0.12345, 0.5],
					[1.4, -0.2]
				]
			},
			{ r: 9, points: [[0.5, 0.5]] }
		])!;
		expect(strokes).toHaveLength(2);
		expect(strokes[0]!.r).toBeCloseTo(0.05, 6);
		expect(strokes[0]!.points[0]).toEqual([0.123, 0.5]);
		expect(strokes[0]!.points[1]).toEqual([1, 0]);
		expect(strokes[1]!.r).toBeCloseTo(MAX_ERASE_RADIUS, 6);
	});

	it('drops junk and empty strokes', () => {
		expect(normalizeErase('nope')).toBeUndefined();
		expect(normalizeErase([null, {}, { r: 0.04, points: [] }])).toBeUndefined();
		expect(
			normalizeErase([
				{
					r: 0.04,
					points: [
						[Number.NaN, 0.5],
						['x', 'y'],
						[0.2, 0.3]
					]
				}
			])
		).toEqual([{ r: 0.04, points: [[0.2, 0.3]] }]);
	});

	it('defaults the radius and caps the stroke count', () => {
		const strokes = normalizeErase(
			Array.from({ length: MAX_ERASE_STROKES + 5 }, () => ({
				points: [[0.5, 0.5]]
			}))
		)!;
		expect(strokes).toHaveLength(MAX_ERASE_STROKES);
		expect(strokes[0]!.r).toBeCloseTo(DEFAULT_ERASE_RADIUS, 6);
	});
});

describe('eraseDigest', () => {
	it('is empty without strokes and stable for the same mask', () => {
		expect(eraseDigest(undefined)).toBe('');
		expect(eraseDigest([])).toBe('');
		const mask: LayerEraseStroke[] = [{ r: 0.05, points: [[0.1, 0.2]] }];
		expect(eraseDigest(mask)).toBe(eraseDigest([{ r: 0.05, points: [[0.1, 0.2]] }]));
	});

	it('changes when a point or the radius changes', () => {
		const base: LayerEraseStroke[] = [{ r: 0.05, points: [[0.1, 0.2]] }];
		expect(eraseDigest(base)).not.toBe(eraseDigest([{ r: 0.05, points: [[0.1, 0.21]] }]));
		expect(eraseDigest(base)).not.toBe(eraseDigest([{ r: 0.06, points: [[0.1, 0.2]] }]));
	});
});

describe('erase geometry', () => {
	it('maps box points through the crop window', () => {
		expect(erasePointToImage([0.5, 0.5])).toEqual([0.5, 0.5]);
		expect(erasePointToImage([0.5, 0.5], { x: 0.2, y: 0.1, w: 0.4, h: 0.6 })).toEqual([0.4, 0.4]);
		expect(erasePointToImage([2, -1], { x: 0.2, y: 0.1, w: 0.4, h: 0.6 })).toEqual([1, 0]);
	});

	it('converts the box radius into a fraction of the image height', () => {
		// Landscape box: the shorter side IS the height.
		expect(eraseRadiusToImage(0.05, 1.6)).toBeCloseTo(0.05, 6);
		// Portrait box: shorter side = width = aspect · height.
		expect(eraseRadiusToImage(0.05, 0.5)).toBeCloseTo(0.025, 6);
		// Crop: only 60% of the image height is shown, so the same on-screen
		// brush is a smaller share of the whole image.
		expect(eraseRadiusToImage(0.05, 1.6, { h: 0.6 })).toBeCloseTo(0.03, 6);
		// Never above the schema cap.
		expect(eraseRadiusToImage(0.5, 1.6)).toBeCloseTo(MAX_ERASE_RADIUS, 6);
	});
});

describe('stroke patches', () => {
	it('converts a box-space stroke into image space', () => {
		const patch = addEraseStroke(
			{ aspect: 2, crop: { x: 0.2, y: 0.1, w: 0.4, h: 0.6 } },
			{ r: 0.05, points: [[0.5, 0.5]] }
		)!;
		expect(patch.erase).toHaveLength(1);
		expect(patch.erase[0]!.points).toEqual([[0.4, 0.4]]);
		expect(patch.erase[0]!.r).toBeCloseTo(0.03, 6);
	});

	it('refuses to grow past the stroke cap', () => {
		const erase = Array.from({ length: MAX_ERASE_STROKES }, () => ({
			r: 0.05,
			points: [[0.5, 0.5]] as Array<[number, number]>
		}));
		expect(addEraseStroke({ aspect: 1, erase }, { r: 0.05, points: [[0.5, 0.5]] })).toBeNull();
	});

	it('undoes one stroke at a time and clears the field when empty', () => {
		const one: LayerEraseStroke[] = [{ r: 0.05, points: [[0.1, 0.2]] }];
		expect(removeLastEraseStroke(one)).toEqual({ erase: undefined });
		expect(removeLastEraseStroke(undefined)).toEqual({ erase: undefined });
		const two: LayerEraseStroke[] = [...one, { r: 0.05, points: [[0.3, 0.4]] }];
		expect(removeLastEraseStroke(two).erase).toEqual(one);
	});
});

describe('paintEraseMask', () => {
	it('paints a dot for a single point and a round-capped line otherwise', () => {
		const { ctx, calls } = recordedContext();
		paintEraseMask(
			ctx as unknown as CanvasRenderingContext2D,
			[
				{ r: 0.1, points: [[0.5, 0.5]] },
				{
					r: 0.05,
					points: [
						[0, 0],
						[1, 1]
					]
				}
			],
			200,
			100
		);
		expect(calls).toEqual([
			'save',
			'op destination-out',
			'beginPath',
			'arc 100 50 10',
			'fill',
			'beginPath',
			'moveTo 0 0',
			'lineTo 200 100',
			'stroke 10',
			'restore'
		]);
	});

	it('does nothing without strokes or a canvas', () => {
		const { ctx, calls } = recordedContext();
		paintEraseMask(ctx as unknown as CanvasRenderingContext2D, undefined, 10, 10);
		paintEraseMask(ctx as unknown as CanvasRenderingContext2D, [{ r: 0.1, points: [] }], 0, 10);
		expect(calls).toEqual([]);
	});
});
