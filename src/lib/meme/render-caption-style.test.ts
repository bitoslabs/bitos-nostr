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
		strokeText: record('strokeText'),
		translate: record('translate'),
		rotate: record('rotate'),
		scale: record('scale')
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

describe('paintOverlay karaoke', () => {
	/** fillText calls paired with the colour that was live when they ran. */
	function fills(ctx: ReturnType<typeof fakeCtx>['calls']) {
		let style = '';
		const out: Array<{ text: string; style: string; align: unknown }> = [];
		for (const call of ctx) {
			if (call.name === 'fillStyle') style = call.args[0] as string;
			if (call.name === 'fillText')
				out.push({ text: call.args[0] as string, style, align: call.args[3] });
		}
		return out;
	}

	const karaoke = (patch: Parameters<typeof sized>[0] = {}) =>
		sized({ text: 'ONE TWO', karaoke: true, startMs: 0, endMs: 600, ...patch });

	it('paints each word separately with the sung ones highlighted', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, karaoke(), canvas, { atMs: 0 });
		const painted = fills(calls);
		expect(painted.map((p) => p.text)).toEqual(['ONE', 'TWO']);
		expect(painted[0]!.style).toBe('#ffe14d');
		expect(painted[1]!.style).toBe('#ffffff');
	});

	it('advances at the word boundary and uses the chosen highlight', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, karaoke({ karaokeColor: '#a3e635' }), canvas, { atMs: 450 });
		const painted = fills(calls);
		expect(painted.map((p) => p.style)).toEqual(['#a3e635', '#a3e635']);
	});

	it('falls back to one fillText when there is no clock or no window', () => {
		for (const [overlay, atMs] of [
			[karaoke(), undefined],
			[karaoke({ startMs: undefined, endMs: undefined }), 100]
		] as const) {
			const { ctx, calls } = fakeCtx();
			paintOverlay(ctx, overlay, canvas, atMs === undefined ? {} : { atMs });
			const painted = fills(calls);
			expect(painted.map((p) => p.text)).toEqual(['ONE TWO']);
			expect(painted[0]!.style).toBe('#ffffff');
		}
	});

	it('draws the outline once for the whole line so word seams stay clean', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, karaoke({ stroke: true }), canvas, { atMs: 300 });
		expect(calls.filter((c) => c.name === 'strokeText').map((c) => c.args[0])).toEqual(['ONE TWO']);
	});
});

describe('paintOverlay rotation', () => {
	it('rotates the block about its anchor (same point the stage uses)', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ rotation: 30 }), canvas);
		const rotates = calls.filter((c) => c.name === 'rotate');
		expect(rotates).toHaveLength(1);
		expect(rotates[0]!.args[0] as number).toBeCloseTo(Math.PI / 6, 6);
		const translates = calls.filter((c) => c.name === 'translate');
		expect(translates[0]!.args.slice(0, 2)).toEqual([500, 500]);
		expect(translates[1]!.args.slice(0, 2)).toEqual([-500, -500]);
	});

	it('leaves an upright caption untouched', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({}), canvas);
		expect(calls.some((c) => c.name === 'rotate')).toBe(false);
	});
});

describe('paintOverlay mirror', () => {
	it('mirrors about the anchor, after any rotation', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ flipH: true, rotation: 45 }), canvas);
		const names = calls.map((c) => c.name);
		expect(names).toContain('rotate');
		const scale = calls.find((c) => c.name === 'scale')!;
		expect(scale.args.slice(0, 2)).toEqual([-1, 1]);
		// Rotation is applied before the mirror.
		expect(names.indexOf('rotate')).toBeLessThan(names.indexOf('scale'));
	});

	it('leaves an unmirrored caption without a scale call', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({}), canvas);
		expect(calls.some((c) => c.name === 'scale')).toBe(false);
	});
});

describe('paintOverlay colours', () => {
	it('outline uses the explicit colour, else the text-inversion', () => {
		const explicit = fakeCtx();
		paintOverlay(explicit.ctx, sized({ stroke: true, strokeColor: '#fde047' }), canvas);
		// The fake context records every strokeStyle assignment as a call.
		// (strokeStyle is a plain property on the fake; read it after painting.)
		expect((explicit.ctx as unknown as { strokeStyle: string }).strokeStyle).toBe('#fde047');

		const autoWhite = fakeCtx();
		paintOverlay(autoWhite.ctx, sized({ stroke: true, color: '#ffffff' }), canvas);
		expect((autoWhite.ctx as unknown as { strokeStyle: string }).strokeStyle).toBe('#000000');

		const autoColour = fakeCtx();
		paintOverlay(autoColour.ctx, sized({ stroke: true, color: '#fde047' }), canvas);
		expect((autoColour.ctx as unknown as { strokeStyle: string }).strokeStyle).toBe('#ffffff');
	});

	it('bar uses the explicit colour at the chosen opacity', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ bar: true, barColor: '#000000', barOpacity: 0.5 }), canvas);
		const fill = calls.find((c) => c.name === 'fillStyle' && String(c.args[0]).startsWith('rgba'));
		expect(fill?.args[0]).toBe('rgba(0,0,0,0.5)');
	});
});

describe('paintOverlay line spacing', () => {
	it('uses the creator spacing for the second line', () => {
		const narrow = { width: 60, height: 1000 };
		const yStep = (lineHeight: number) => {
			const { ctx, calls } = fakeCtx();
			paintOverlay(
				ctx,
				makeOverlay({ text: 'ABCDE FGHIJ', size: 0.1, caps: false, lineHeight }),
				narrow
			);
			const fills = calls.filter((c) => c.name === 'fillText');
			expect(fills.length).toBe(2);
			return (fills[1]!.args[2] as number) - (fills[0]!.args[2] as number);
		};
		expect(yStep(1.5)).toBeCloseTo(150, 6);
		expect(yStep(1.12)).toBeCloseTo(112, 6);
	});
});

describe('paintOverlay short-hex bar', () => {
	it('renders #fff as white, not the black fallback', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ bar: true, barColor: '#fff', barOpacity: 0.5 }), canvas);
		const fill = calls.find((c) => c.name === 'fillStyle' && String(c.args[0]).startsWith('rgba'));
		expect(fill?.args[0]).toBe('rgba(255,255,255,0.5)');
	});
});

describe('paintOverlay bar width', () => {
	it('spans the whole frame when full-width', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ bar: true, barFull: true, barOpacity: 1 }), canvas);
		const move = calls.find((c) => c.name === 'moveTo')!;
		expect(move.args[0]).toBe(0);
		const arc = calls.find((c) => c.name === 'arcTo')!;
		expect(arc.args[0]).toBeCloseTo(1000, 6); // right edge of the 1000px canvas
	});

	it('hugs the text when not full-width', () => {
		const { ctx, calls } = fakeCtx();
		paintOverlay(ctx, sized({ bar: true, barOpacity: 1 }), canvas);
		const move = calls.find((c) => c.name === 'moveTo')!;
		expect(move.args[0] as number).toBeGreaterThan(0);
	});
});
