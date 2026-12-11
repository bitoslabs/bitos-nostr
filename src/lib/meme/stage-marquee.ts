/**
 * Pure geometry for the stage's marquee selection. Kept out of the component
 * so the hit-testing rules are testable without a browser.
 */
export interface StageRect {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

export interface NormalizedRect {
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
	/** True for a click-sized drag (nothing should be selected). */
	tiny: boolean;
}

/** Click-vs-drag threshold in normalized stage units (~1.2% of the edge). */
export const MARQUEE_MIN_SIZE = 0.012;

export function normalizeRect(rect: StageRect): NormalizedRect {
	const minX = Math.min(rect.x0, rect.x1);
	const maxX = Math.max(rect.x0, rect.x1);
	const minY = Math.min(rect.y0, rect.y1);
	const maxY = Math.max(rect.y0, rect.y1);
	return {
		minX,
		maxX,
		minY,
		maxY,
		tiny: maxX - minX < MARQUEE_MIN_SIZE && maxY - minY < MARQUEE_MIN_SIZE
	};
}

/** Objects are selected when their center lands inside the marquee. */
export function pointInRect(x: number, y: number, rect: NormalizedRect): boolean {
	return x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;
}
