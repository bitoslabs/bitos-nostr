/**
 * Eraser brush for image-layer cut-outs — "rub out the leftover background
 * the color flood-fill could not reach".
 *
 * Strokes live in NORMALIZED IMAGE space (0–1 × 0–1), so the mask follows the
 * layer through resize, rotation and re-crop, and is applied to the full
 * natural bitmap before the crop window is shown. The brush radius is a
 * fraction of the image HEIGHT (see `eraseRadiusToImage` for the box→image
 * conversion). Pure schema + canvas painting — the asset cache owns bitmaps.
 */

export interface LayerEraseStroke {
	/** Brush radius as a fraction of the image height. */
	r: number;
	/** Points in normalized image space (0–1 × 0–1). */
	points: Array<[number, number]>;
}

export const MAX_ERASE_STROKES = 24;
export const MAX_ERASE_POINTS_PER_STROKE = 400;
/** Total recorded points per layer — keeps drafts in a sane localStorage size. */
export const MAX_ERASE_POINTS_PER_LAYER = 4000;
export const MIN_ERASE_RADIUS = 0.006;
export const MAX_ERASE_RADIUS = 0.3;
export const DEFAULT_ERASE_RADIUS = 0.06;

const COORD_STEP = 1000; // 3 decimals ≈ 1px on a 1000px image

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
	return Math.round(clamp(value, 0, 1) * COORD_STEP) / COORD_STEP;
}

function finite(value: unknown): number | null {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}

/** Tolerant parse of stored strokes (`{ r, points: [[x, y], …] }`). */
export function normalizeErase(raw: unknown): LayerEraseStroke[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const strokes: LayerEraseStroke[] = [];
	let budget = MAX_ERASE_POINTS_PER_LAYER;
	for (const value of raw.slice(0, MAX_ERASE_STROKES)) {
		if (budget <= 0) break;
		if (!value || typeof value !== 'object') continue;
		const o = value as Record<string, unknown>;
		const r = clamp(finite(o.r) ?? DEFAULT_ERASE_RADIUS, MIN_ERASE_RADIUS, MAX_ERASE_RADIUS);
		if (!Array.isArray(o.points)) continue;
		const points: Array<[number, number]> = [];
		for (const point of o.points.slice(0, Math.min(MAX_ERASE_POINTS_PER_STROKE, budget))) {
			if (!Array.isArray(point) || point.length < 2) continue;
			const x = finite(point[0]);
			const y = finite(point[1]);
			if (x === null || y === null) continue;
			points.push([round3(x), round3(y)]);
		}
		if (!points.length) continue;
		budget -= points.length;
		strokes.push({ r: Math.round(r * 1000) / 1000, points });
	}
	return strokes.length ? strokes : undefined;
}

/** Stable short digest of a mask — part of the rendered-asset cache key. */
export function eraseDigest(strokes: LayerEraseStroke[] | undefined): string {
	if (!strokes?.length) return '';
	let hash = 0x811c9dc5;
	const push = (value: string) => {
		for (let i = 0; i < value.length; i++) {
			hash ^= value.charCodeAt(i);
			hash = Math.imul(hash, 0x01000193);
		}
	};
	for (const stroke of strokes) {
		push(`${Math.round(stroke.r * 1000)}:`);
		for (const [x, y] of stroke.points) push(`${Math.round(x * 1000)},${Math.round(y * 1000)};`);
	}
	return (hash >>> 0).toString(36);
}

/**
 * Map a point from the layer's displayed box (which shows the CROPPED window)
 * into normalized whole-image space.
 */
export function erasePointToImage(
	point: [number, number],
	crop?: { x: number; y: number; w: number; h: number }
): [number, number] {
	return crop
		? [clamp(crop.x + point[0] * crop.w, 0, 1), clamp(crop.y + point[1] * crop.h, 0, 1)]
		: [clamp(point[0], 0, 1), clamp(point[1], 0, 1)];
}

/**
 * Convert a brush radius measured on the layer box (fraction of the box's
 * shorter side) into the stored unit: a fraction of the image height.
 *
 * The box shows the crop window, so `aspect` is the CROPPED aspect and
 * `crop.h` shrinks the window's height relative to the whole image. With
 * A = box aspect, the displayed shorter side equals `crop.h · min(A, 1)` of
 * the image height.
 */
export function eraseRadiusToImage(
	boxRadius: number,
	aspect: number,
	crop?: { h: number }
): number {
	const safeAspect = aspect > 0 ? aspect : 1;
	const heightFraction = boxRadius * Math.min(1, safeAspect) * (crop?.h ?? 1);
	return clamp(heightFraction, MIN_ERASE_RADIUS, MAX_ERASE_RADIUS);
}

/**
 * Patch that appends one brush stroke. `stroke` arrives in BOX space (as the
 * surface painted it); this converts to image space. Null when the cap is hit.
 */
export function addEraseStroke(
	layer: {
		aspect: number;
		crop?: { x: number; y: number; w: number; h: number };
		erase?: LayerEraseStroke[];
	},
	stroke: { points: Array<[number, number]>; r: number }
): { erase: LayerEraseStroke[] } | null {
	if ((layer.erase?.length ?? 0) >= MAX_ERASE_STROKES) return null;
	return {
		erase: [
			...(layer.erase ?? []),
			{
				r: eraseRadiusToImage(stroke.r, layer.aspect, layer.crop),
				points: stroke.points.map((point) => erasePointToImage(point, layer.crop))
			}
		]
	};
}

/** Patch that drops the last stroke (undefined when none remain). */
export function removeLastEraseStroke(erase: LayerEraseStroke[] | undefined): {
	erase: LayerEraseStroke[] | undefined;
} {
	if (!erase?.length) return { erase: undefined };
	const rest = erase.slice(0, -1);
	return { erase: rest.length ? rest : undefined };
}

/** Paint the mask as destination-out — call after the image is drawn. */ export function paintEraseMask(
	ctx: CanvasRenderingContext2D,
	strokes: LayerEraseStroke[] | undefined,
	width: number,
	height: number
): void {
	if (!strokes?.length || !(width > 0) || !(height > 0)) return;
	ctx.save();
	ctx.globalCompositeOperation = 'destination-out';
	ctx.strokeStyle = '#000';
	ctx.fillStyle = '#000';
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	for (const stroke of strokes) {
		const radius = Math.max(0.5, stroke.r * height);
		if (stroke.points.length === 1) {
			const [x, y] = stroke.points[0]!;
			ctx.beginPath();
			ctx.arc(x * width, y * height, radius, 0, Math.PI * 2);
			ctx.fill();
			continue;
		}
		ctx.lineWidth = radius * 2;
		ctx.beginPath();
		stroke.points.forEach(([x, y], index) => {
			if (index === 0) ctx.moveTo(x * width, y * height);
			else ctx.lineTo(x * width, y * height);
		});
		ctx.stroke();
	}
	ctx.restore();
}
