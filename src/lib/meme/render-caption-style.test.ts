import { describe, expect, it } from 'vitest';
import { paintOverlay } from './render';
import { makeOverlay } from './schema';

/**
 * The export painter is the source of truth for caption typography — the stage
 * preview and the mobile sheet both copy this behaviour. A fake 2D context
 * keeps the assertions cheap while pinning the three things a creator can now
 * change: the alignment anchor, the outline width, and the bar's alpha.
 */
type Call = { name: string; args: unknown[] };

function fakeCtx() {
	const calls: Call[] = [];
	const state = { textAlign: 'start', lineWidth: 0, fillStyle: '' };
	const record =
		(name: string) =>
		(...args: unknown[]) => {
			calls.push({ name, args: [...args, state.textAlign] });
		};
	const ctx = {
		font: '',
		textBaseline: 'alphabetic',
		lineJoin: '',
		miterLimit: 0,
		strokeStyle: '',
		globalAlpha: 1,
		get textAlign() {
			return state.textAlign;
		},
		set textAlign(value: string) {
			state.textAlign = value;
		},
		get lineWidth() {
			return state.lineWidth;
		},
		set lineWidth(value: number) {
			state.lineWidth = value;
		},
		get fillStyle() {
			return state.fillStyle;
		},
		set fillStyle(value: string) {
			state.fillStyle = value;
			calls.push({ name: 'fillStyle', args: [value, state.textAlign] });
		},
		measureText: (text: string) => ({ width: text.length * 10 }),
		save: () => calls.push({ name: 'save', args: [] }),
		restore: () => calls.push({ name: 'restore', args: [] }),
		fill: record('fill'),
		beginPath: record('beginPath'),
		closePath: record('closePath'),
		moveTo: record('moveTo'),
		arcTo: record('arcTo'),
		fillText: record('fillText'),
		strokeText: record('strokeText')
	};
	return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const canvas = { width: 1000, height: 1000 };
/** canvas 1000px tall → size 0.1 = 100px glyphs; "AB" measures 20px. */
const sized = (patch: Parameters<typeof makeOverlay>[0]) =>
	makeOverlay({ text: 'AB', size: 0.1, x: 0.5, y: 0.5, caps: false, ...patch });

describe('paintOverlay alignment', () => {
	it('sets canvas textAlign and keeps x as the anchor', () => {
		for (const align of ['left', 'center', 'right'] as const) {
			const { ctx, calls } = fakeCtx();
			paintOverlay(ctx, sized({ align }), canvas);
			const fill = calls.find((c) => c.name === 'fillText')!;
			expect(align).toBeTruthy();
			// Every alignment draws at the SAME x — alignment, not position,
			// decides which edge of the line lands there.
			expect(fill.args[1]).toBeCloseTo(500, 6);
			expect(fill.args[3]).toBe(align);
		}
	});

	it('centres by default (old slots keep their look)', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({}), canvas);
		expect(calls.find((c) => c.name === 'fillText')!.args[3]).toBe('center');
	});

	it('anchors the contrast bar to the aligned edge', () => {
		const starts = (align: 'left' | 'center' | 'right') => {
			const { ctx, calls } = fakeCtx();
			paintOverlay(ctx, sized({ align, bar: true, barOpacity: 1 }), canvas);
			const move = calls.find((c) => c.name === 'moveTo')!;
			return move.args[0] as number;
		};
		const center = starts('center');
		const left = starts('left');
		const right = starts('right');
		// "AB" measures 20px here, so each step is half the line box.
		expect(left - center).toBeCloseTo(10, 6);
		expect(center - right).toBeCloseTo(10, 6);
	});
});

describe('paintOverlay outline + bar strength', () => {
	it('scales the outline with strokeWidth', () => {
		const lineWidthFor = (strokeWidth: number) => {
			const { ctx, calls } = fakeCtx();
			paintOverlay(ctx, sized({ stroke: true, strokeWidth }), canvas);
			expect(calls.some((c) => c.name === 'strokeText')).toBe(true);
			return (ctx as unknown as { lineWidth: number }).lineWidth;
		};
		// px = 100 → 0.15 is a 15px stroke; the old hard-coded 0.08 gave 8px.
		expect(lineWidthFor(0.15)).toBeCloseTo(15, 6);
		expect(lineWidthFor(0.01)).toBeCloseTo(2, 6); // floor keeps thin text legible
	});

	it('applies barOpacity to the pill, following the text colour', () => {
		const pillFill = (patch: Parameters<typeof sized>[0]) => {
			const { ctx, calls } = fakeCtx();
			paintOverlay(ctx, sized(patch), canvas);
			return calls
				.filter((c) => c.name === 'fillStyle')
				.map((c) => c.args[0])
				.find((style) => typeof style === 'string' && style.startsWith('rgba('));
		};
		expect(pillFill({ bar: true, barOpacity: 0.3 })).toBe('rgba(0,0,0,0.3)');
		expect(pillFill({ bar: true, barOpacity: 0.3, color: '#fde047' })).toBe(
			'rgba(255,255,255,0.3)'
		);
		expect(pillFill({ bar: true })).toBe('rgba(0,0,0,0.55)');
	});
});
