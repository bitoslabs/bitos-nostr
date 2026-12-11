import { describe, expect, it } from 'vitest';
import {
	clampDrawingDelta,
	drawingBounds,
	drawingsBounds,
	drawingVisibleAt,
	makeDrawingStroke,
	normalizeDrawingGroups,
	normalizeDrawingPoints,
	paintDrawingGroups,
	shiftDrawing,
	simplifyDrawingPoints,
	translateDrawingGroup,
	type DrawingGroup
} from './drawing';

describe('drawing model', () => {
	it('clamps coordinates and keeps pointer times monotonic', () => {
		expect(
			normalizeDrawingPoints([
				{ x: -2, y: 2, atMs: 20, pressure: 2 },
				{ x: 0.5, y: 0.5, atMs: 4 }
			])
		).toEqual([
			{ x: 0, y: 1, atMs: 20, pressure: 1 },
			{ x: 0.5, y: 0.5, atMs: 20 }
		]);
	});

	it('normalizes eraser strokes as nondestructive destination-out paths', () => {
		const groups = normalizeDrawingGroups([
			{
				label: 'Erase',
				strokes: [{ tool: 'eraser', points: [{ x: 0.2, y: 0.3, atMs: 0 }] }]
			}
		]);
		expect(groups).toHaveLength(1);
		expect(groups[0]!.strokes[0]!.blendMode).toBe('destination-out');
	});

	it('smooths a straight path while retaining endpoint timing', () => {
		const points = [
			{ x: 0, y: 0, atMs: 0 },
			{ x: 0.25, y: 0.001, atMs: 100 },
			{ x: 0.5, y: 0, atMs: 200 },
			{ x: 1, y: 0, atMs: 300 }
		];
		const simplified = simplifyDrawingPoints(points, 'smooth');
		expect(simplified).toEqual([points[0], points[3]]);
		expect(simplified.map((point) => point.atMs)).toEqual([0, 300]);
	});

	it('keeps line and arrow as portable drawing tools', () => {
		expect(makeDrawingStroke({ tool: 'line' }).tool).toBe('line');
		expect(makeDrawingStroke({ tool: 'arrow' }).tool).toBe('arrow');
		expect(makeDrawingStroke({ tool: 'rectangle' }).tool).toBe('rectangle');
		expect(makeDrawingStroke({ tool: 'ellipse' }).tool).toBe('ellipse');
	});

	it('knows when a group is on screen for marquee picking', () => {
		const group: DrawingGroup = {
			id: 'g',
			label: 'Scribble',
			playback: 'static',
			startMs: 0,
			visibleFromMs: 1000,
			visibleUntilMs: 2000,
			strokes: [makeDrawingStroke({ points: [{ x: 0.5, y: 0.5, atMs: 0 }] })]
		};
		expect(drawingVisibleAt(group, undefined)).toBe(true); // still canvas
		expect(drawingVisibleAt(group, 500)).toBe(false);
		expect(drawingVisibleAt(group, 1500)).toBe(true);
		expect(drawingVisibleAt(group, 2500)).toBe(false);
		expect(drawingVisibleAt({ ...group, hidden: true }, 1500)).toBe(false);
	});
});

describe('drawing bounds and moves', () => {
	function groupWith(points: Array<{ x: number; y: number }>, width = 0.02): DrawingGroup {
		return {
			id: 'g',
			label: 'Scribble',
			playback: 'static',
			startMs: 0,
			visibleFromMs: 0,
			strokes: [
				makeDrawingStroke({
					tool: 'pen',
					width,
					points: points.map((p, i) => ({ ...p, atMs: i * 10 }))
				})
			]
		};
	}

	it('boxes the ink and pads it by half the stroke width', () => {
		const box = drawingBounds(
			groupWith([
				{ x: 0.1, y: 0.2 },
				{ x: 0.5, y: 0.6 }
			])
		)!;
		expect(box.minX).toBeCloseTo(0.09, 6);
		expect(box.minY).toBeCloseTo(0.19, 6);
		expect(box.maxX).toBeCloseTo(0.51, 6);
		expect(box.maxY).toBeCloseTo(0.61, 6);
	});

	it('has no box for an empty drawing', () => {
		expect(drawingBounds(groupWith([]))).toBeNull();
		expect(drawingsBounds([groupWith([])])).toBeNull();
	});

	it('unions several drawings for a shared drag clamp', () => {
		const a = groupWith([{ x: 0.1, y: 0.1 }]);
		const b = groupWith([{ x: 0.8, y: 0.9 }]);
		const union = drawingsBounds([a, b])!;
		expect(union.minX).toBeCloseTo(0.09, 6);
		expect(union.minY).toBeCloseTo(0.09, 6);
		expect(union.maxX).toBeCloseTo(0.81, 6);
		expect(union.maxY).toBeCloseTo(0.91, 6);
	});

	it('clamps a delta so the drawing cannot leave the stage', () => {
		const bounds = { minX: 0.05, minY: 0.1, maxX: 0.9, maxY: 0.8 };
		const right = clampDrawingDelta(bounds, 0.5, 0.5);
		expect(right.dx).toBeCloseTo(0.1, 6);
		expect(right.dy).toBeCloseTo(0.2, 6);
		const left = clampDrawingDelta(bounds, -0.2, -0.3);
		expect(left.dx).toBeCloseTo(-0.05, 6);
		expect(left.dy).toBeCloseTo(-0.1, 6);
	});

	it('shifts every point and translates a drawing as a whole', () => {
		const group = groupWith([
			{ x: 0.1, y: 0.1 },
			{ x: 0.4, y: 0.5 }
		]);
		const moved = shiftDrawing(group, 0.2, 0.1);
		const [first, second] = moved.strokes[0]!.points;
		expect(first!.x).toBeCloseTo(0.3, 6);
		expect(first!.y).toBeCloseTo(0.2, 6);
		expect(second!.x).toBeCloseTo(0.6, 6);
		expect(second!.y).toBeCloseTo(0.6, 6);
		expect(first!.atMs).toBe(0); // timing survives a move
		// Pushed past the right edge: the drawing stops with its ink inside.
		const pinned = translateDrawingGroup(group, 0.9, 0);
		const box = drawingBounds(pinned)!;
		expect(box.maxX).toBeCloseTo(1, 5);
		expect(box.minX).toBeCloseTo(0.68, 5);
	});
});

describe('paintDrawingGroups', () => {
	function recordedContext() {
		const calls: string[] = [];
		const ctx = {
			calls,
			save: () => {},
			restore: () => {},
			beginPath: () => {},
			moveTo: (x: number, y: number) => calls.push(`moveTo ${x} ${y}`),
			lineTo: (x: number, y: number) => calls.push(`lineTo ${x} ${y}`),
			rect: (x: number, y: number) => calls.push(`rect ${x} ${y}`),
			ellipse: (x: number, y: number, rx: number, ry: number) =>
				calls.push(`ellipse ${x} ${y} ${rx} ${ry}`),
			arc: (x: number, y: number, r: number) => calls.push(`arc ${x} ${y} ${r}`),
			stroke: () => calls.push('stroke'),
			fill: () => calls.push('fill')
		};
		return ctx as unknown as CanvasRenderingContext2D & { calls: string[] };
	}

	it('strokes ellipses without a stray chord from the drag corner', () => {
		const ctx = recordedContext();
		const stroke = makeDrawingStroke({
			tool: 'ellipse',
			points: [
				{ x: 0.2, y: 0.2, atMs: 0 },
				{ x: 0.8, y: 0.6, atMs: 120 }
			]
		});
		paintDrawingGroups(
			ctx,
			[
				{
					id: 'g1',
					label: 'Shape',
					playback: 'static',
					startMs: 0,
					visibleFromMs: 0,
					strokes: [stroke]
				}
			],
			{ width: 100, height: 100 }
		);
		// The subpath starts on the rim at angle 0 (cx+rx, cy), never on the
		// drag corner, and nothing may bridge the two with a straight line.
		expect(ctx.calls).toEqual(['moveTo 80 40', 'ellipse 50 40 30 20', 'stroke']);
	});

	it('still paths freehand strokes through every recorded point', () => {
		const ctx = recordedContext();
		const stroke = makeDrawingStroke({
			tool: 'pen',
			points: [
				{ x: 0.1, y: 0.1, atMs: 0 },
				{ x: 0.5, y: 0.5, atMs: 50 },
				{ x: 0.9, y: 0.9, atMs: 100 }
			]
		});
		paintDrawingGroups(
			ctx,
			[
				{
					id: 'g1',
					label: 'Scribble',
					playback: 'static',
					startMs: 0,
					visibleFromMs: 0,
					strokes: [stroke]
				}
			],
			{ width: 100, height: 100 }
		);
		expect(ctx.calls).toEqual(['moveTo 10 10', 'lineTo 50 50', 'lineTo 90 90', 'stroke']);
	});
});
