/**
 * Keyboard nudging for stage objects. Captions, image layers and drawings are
 * all placed with normalized 0–1 coordinates, so one delta type serves all
 * three — and the clamping (which is what keeps an object reachable) lives here
 * instead of being re-derived in the 8k-line shell.
 */
import type { MemeTextOverlay } from './schema';
import type { MemeImageOverlay } from './image-overlay';

/** One arrow press moves a stage object by 0.5% of the stage. */
export const NUDGE_STEP = 0.005;
/** ⇧ turns that into 5% — the coarse move. */
export const NUDGE_STEP_LARGE = 0.05;

export interface NudgeDelta {
	dx: number;
	dy: number;
}

/**
 * Arrow key → stage delta. Returns null for anything that is not an arrow, so
 * callers can `if (!delta) …` and leave other keys alone.
 */
export function nudgeDeltaFor(key: string, shift = false): NudgeDelta | null {
	const step = shift ? NUDGE_STEP_LARGE : NUDGE_STEP;
	switch (key) {
		case 'ArrowLeft':
			return { dx: -step, dy: 0 };
		case 'ArrowRight':
			return { dx: step, dy: 0 };
		case 'ArrowUp':
			return { dx: 0, dy: -step };
		case 'ArrowDown':
			return { dx: 0, dy: step };
		default:
			return null;
	}
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The delta for a MULTI-selection, or null when this key isn't a group nudge.
 *
 * Rules, in one place so the shell can't drift from them:
 *   • two or more selected objects move together (one object uses its own path);
 *   • ⌥ is reserved for the layer z-order shortcut, so it never nudges;
 *   • anything that isn't an arrow is not a nudge at all.
 */
export function groupNudgeDelta(
	key: string,
	shift: boolean,
	alt: boolean,
	selectionCount: number
): NudgeDelta | null {
	if (alt || selectionCount < 2) return null;
	return nudgeDeltaFor(key, shift);
}

/**
 * Move a caption's anchor, keeping it on the stage. The anchor is what the
 * renderer and the DOM preview both position against, so clamping it is enough
 * to keep the whole caption reachable.
 */
export function nudgeOverlay(overlay: MemeTextOverlay, delta: NudgeDelta): MemeTextOverlay {
	return {
		...overlay,
		x: clamp01(overlay.x + delta.dx),
		y: clamp01(overlay.y + delta.dy)
	};
}

/** Same contract for an image layer (its x/y is also the centre anchor). */
export function nudgeLayer(layer: MemeImageOverlay, delta: NudgeDelta): MemeImageOverlay {
	return {
		...layer,
		x: clamp01(layer.x + delta.dx),
		y: clamp01(layer.y + delta.dy)
	};
}

/**
 * Read a coordinate typed as a PERCENT (0–100) into the 0–1 model the stage
 * uses. Junk keeps the current value, out-of-range input clamps — typing "150"
 * should park the caption at the edge, not silently do nothing.
 */
export function parseStagePercent(
	raw: string | number | null | undefined,
	fallback: number
): number {
	if (raw === null || raw === undefined || raw === '') return fallback;
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value)) return fallback;
	return clamp01(value / 100);
}

/** Put a caption's anchor at an exact point (both axes clamped to the stage). */
export function placeOverlay(overlay: MemeTextOverlay, x: number, y: number): MemeTextOverlay {
	return { ...overlay, x: clamp01(x), y: clamp01(y) };
}
