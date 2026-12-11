/**
 * Stage alignment snapping for the meme editor.
 *
 * Captions and image layers are positioned in normalized stage coordinates
 * (0–1). While dragging, a value within SNAP_RADIUS of the middle locks to
 * exactly 0.5 so the element is properly centered instead of "almost". The
 * editor shows a guide line whenever a snap is active.
 */
export const SNAP_RADIUS = 0.012;

export interface SnappedAxis {
	value: number;
	snapped: boolean;
}

/** Snap one normalized axis toward the stage center (0.5). */
export function snapToCenter(value: number): SnappedAxis {
	if (!Number.isFinite(value)) return { value: 0.5, snapped: false };
	const clamped = Math.min(1, Math.max(0, value));
	// Epsilon so the exact boundary (0.5 ± SNAP_RADIUS) still snaps despite
	// binary float error (0.512 - 0.5 is 0.012000000000000010).
	const within = Math.abs(clamped - 0.5) - SNAP_RADIUS < 1e-9;
	return within ? { value: 0.5, snapped: true } : { value: clamped, snapped: false };
}

/** Snap both axes at once — what the drag handlers call. */
export function snapToStageCenter(
	x: number,
	y: number
): {
	x: SnappedAxis;
	y: SnappedAxis;
} {
	return { x: snapToCenter(x), y: snapToCenter(y) };
}
