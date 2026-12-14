/**
 * Ken Burns for still memes — a slow push/pan across the picture so a photo
 * exports as a moving video instead of a static JPEG.
 *
 * The motion is expressed as the same `MediaTransform` the stage and the
 * renderer already understand ({ scale, x, y }), so it composes with the
 * creator's framing and any zoom windows instead of fighting them: this module
 * only answers "how far along is the move at time t".
 */

export type StillMotionId = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface StillMotionPreset {
	id: StillMotionId;
	label: string;
	hint: string;
}

export const STILL_MOTIONS: readonly StillMotionPreset[] = [
	{ id: 'none', label: 'None', hint: 'A still frame' },
	{ id: 'zoom-in', label: 'Zoom in', hint: 'Slowly push into the picture' },
	{ id: 'zoom-out', label: 'Zoom out', hint: 'Start close, pull back' },
	{ id: 'pan-left', label: 'Pan ←', hint: 'Drift across the frame to the left' },
	{ id: 'pan-right', label: 'Pan →', hint: 'Drift across the frame to the right' }
];

/** Default length of a motion-only still export (no sounds to time it). */
export const STILL_MOTION_DURATION_SEC = 3;

/** How far a zoom moves across the whole clip (1 → 1.12 is a gentle push). */
export const STILL_MOTION_ZOOM = 0.12;
/** How far a pan travels, in stage fractions (kept inside the frame). */
export const STILL_MOTION_PAN = 0.06;

export function stillMotionOf(raw: unknown): StillMotionId {
	const found = STILL_MOTIONS.find((preset) => preset.id === raw);
	return found ? found.id : 'none';
}

/** Smoothstep: no jolt at either end, which is what makes it read as a camera. */
export function easeStillMotion(progress: number): number {
	const t = Math.min(1, Math.max(0, progress));
	return t * t * (3 - 2 * t);
}

export interface StillMotionTransform {
	scale: number;
	/** Offset in stage fractions (x right, y down). */
	x: number;
	y: number;
}

/**
 * The transform at `progress` (0–1) through the clip. Scale is centred by the
 * renderer, so a zoom needs no offset; pans return a small offset and no zoom.
 */
export function stillMotionAt(motion: StillMotionId, progress: number): StillMotionTransform {
	if (motion === 'none') return { scale: 1, x: 0, y: 0 };
	const eased = easeStillMotion(progress);
	switch (motion) {
		case 'zoom-in':
			return { scale: 1 + STILL_MOTION_ZOOM * eased, x: 0, y: 0 };
		case 'zoom-out':
			return { scale: 1 + STILL_MOTION_ZOOM * (1 - eased), x: 0, y: 0 };
		case 'pan-left':
			return { scale: 1 + STILL_MOTION_ZOOM / 2, x: STILL_MOTION_PAN * (0.5 - eased), y: 0 };
		case 'pan-right':
			return { scale: 1 + STILL_MOTION_ZOOM / 2, x: STILL_MOTION_PAN * (eased - 0.5), y: 0 };
		default:
			return { scale: 1, x: 0, y: 0 };
	}
}

/**
 * Fold a still motion into an existing transform. The creator's framing is the
 * base (so a pre-zoomed photo keeps its crop) and the move multiplies in.
 */
export function composeStillMotion(
	base: { scale: number; x: number; y: number },
	motion: StillMotionTransform
): { scale: number; x: number; y: number } {
	return {
		scale: base.scale * motion.scale,
		x: base.x + motion.x,
		y: base.y + motion.y
	};
}
