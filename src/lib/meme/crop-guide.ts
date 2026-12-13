/**
 * Crop guides — the centred rectangles a feed or story crop keeps when the
 * platform re-frames your artboard. Memes are captioned to the edges, so the
 * useful question before publishing is "does my bottom line survive a square
 * preview?", not "what does the canvas look like".
 *
 * Pure geometry, in the stage's normalized 0–1 space, so the same numbers drive
 * the preview overlay and any future export-side warning.
 */

export interface CropAspect {
	id: string;
	label: string;
	/** width / height of the crop. */
	aspect: number;
}

/** The two re-frames that actually bite: in-feed 4:5 and the square preview. */
export const CROP_GUIDES: readonly CropAspect[] = [
	{ id: 'feed', label: '4:5 feed', aspect: 4 / 5 },
	{ id: 'square', label: '1:1', aspect: 1 }
];

export interface CropRect {
	/** Normalized 0–1, relative to the stage. */
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * The largest centred rectangle of `aspect` (w/h) that fits inside a `width` ×
 * `height` stage. A crop narrower than the stage keeps the full height; a wider
 * one keeps the full width. Unusable input returns the whole stage rather than
 * a zero-sized box.
 */
export function cropRectFor(width: number, height: number, aspect: number): CropRect {
	if (!(width > 0) || !(height > 0) || !(aspect > 0)) {
		return { left: 0, top: 0, width: 1, height: 1 };
	}
	const stageAspect = width / height;
	if (stageAspect > aspect) {
		// Stage is wider than the crop: full height, crop the sides.
		const cropWidth = aspect / stageAspect;
		return { left: (1 - cropWidth) / 2, top: 0, width: cropWidth, height: 1 };
	}
	// Stage is taller: full width, crop top and bottom.
	const cropHeight = stageAspect / aspect;
	return { left: 0, top: (1 - cropHeight) / 2, width: 1, height: cropHeight };
}

/** Every guide's rect for a stage, ready to render. */
export function cropGuidesFor(
	width: number,
	height: number
): Array<CropRect & { id: string; label: string }> {
	return CROP_GUIDES.map((guide) => ({
		...cropRectFor(width, height, guide.aspect),
		id: guide.id,
		label: guide.label
	}));
}

/** Small tolerance so a caption anchored a hair outside still counts as cut. */
export const CROP_TOLERANCE = 0.02;

/**
 * Is this caption's anchor outside the crop window? Anchor-based on purpose:
 * it's the one number both shells and the renderer agree on, and a caption
 * anchored outside is the case worth warning about. `tolerance` forgives an
 * anchor that sits within a hair of the edge.
 */
export function anchorOutsideCrop(
	point: { x: number; y: number },
	rect: CropRect,
	tolerance = CROP_TOLERANCE
): boolean {
	return (
		point.x < rect.left - tolerance ||
		point.x > rect.left + rect.width + tolerance ||
		point.y < rect.top - tolerance ||
		point.y > rect.top + rect.height + tolerance
	);
}

/** How many captions sit outside the crop — the number to warn about. */
export function captionsOutsideCrop(
	captions: Array<{ x: number; y: number }>,
	rect: CropRect,
	tolerance = CROP_TOLERANCE
): number {
	return captions.filter((caption) => anchorOutsideCrop(caption, rect, tolerance)).length;
}
