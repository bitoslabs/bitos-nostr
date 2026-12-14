/**
 * The colour rules a caption shares between the canvas exporter and both DOM
 * stages.
 *
 * These used to be duplicated three times — and drifted: `paintOverlay`
 * inverted the outline for coloured text while the DOM hard-coded black, so a
 * yellow caption previewed with a black ring and exported with a white one.
 * One pure module means a new colour rule cannot be added to one surface only.
 */
import { DEFAULT_BAR_OPACITY, withAlpha, type CaptionAlign, type MemeTextOverlay } from './schema';

type ColourInput = Pick<MemeTextOverlay, 'color' | 'strokeColor' | 'barColor' | 'barOpacity'>;

/** Outline colour: the creator's pick, else the opposite of the text colour. */
export function captionOutlineColor(
	overlay: Pick<MemeTextOverlay, 'color' | 'strokeColor'>
): string {
	return overlay.strokeColor ?? (overlay.color.toLowerCase() === '#ffffff' ? '#000000' : '#ffffff');
}

/** Bar fill: the creator's pick at the bar opacity, else the auto inversion. */
export function captionBarFill(overlay: ColourInput): string {
	const alpha = overlay.barOpacity ?? DEFAULT_BAR_OPACITY;
	if (overlay.barColor) return withAlpha(overlay.barColor, alpha);
	return overlay.color.toLowerCase() === '#ffffff'
		? `rgba(0,0,0,${alpha})`
		: `rgba(255,255,255,${alpha})`;
}

/**
 * Bar geometry as fractions of the font size. The canvas pill and both DOM
 * bars used to pick their own numbers (0.22em vertical on canvas, 0.1em on the
 * desktop preview, 0.08em on mobile), so the subtitle bar changed height when
 * you switched shells. `padY` is the TOTAL vertical padding (canvas semantics);
 * CSS uses half of it per side.
 */
export const CAPTION_BAR = { padX: 0.35, padY: 0.22, radius: 0.18 } as const;

/** 8-neighbour outline ring (dx, dy in edge units) — the DOM twin of strokeText. */
export const CAPTION_OUTLINE_RING: ReadonlyArray<readonly [number, number]> = [
	[-1, -1],
	[1, -1],
	[-1, 1],
	[1, 1],
	[0, -1],
	[0, 1],
	[-1, 0],
	[1, 0]
];

/**
 * Anchor mapping shared by both stages: `translate` carries the alignment and
 * `transform-origin` pivots rotation/mirror on the same edge the canvas uses.
 */
export function captionAlignLayout(align: CaptionAlign): {
	shiftX: '0' | '-50%' | '-100%';
	origin: '0%' | '50%' | '100%';
} {
	if (align === 'left') return { shiftX: '0', origin: '0%' };
	if (align === 'right') return { shiftX: '-100%', origin: '100%' };
	return { shiftX: '-50%', origin: '50%' };
}
