/**
 * The colour rules a caption shares between the canvas exporter and both DOM
 * stages.
 *
 * These used to be duplicated three times — and drifted: `paintOverlay`
 * inverted the outline for coloured text while the DOM hard-coded black, so a
 * yellow caption previewed with a black ring and exported with a white one.
 * One pure module means a new colour rule cannot be added to one surface only.
 */
import { DEFAULT_BAR_OPACITY, withAlpha, type MemeTextOverlay } from './schema';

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
