/**
 * Caption style presets — one tap for the looks a meme actually uses, plus the
 * single canonical definition of what "style" means.
 *
 * Two rules keep this honest:
 *   • Layout is NOT style. A preset never touches `x`/`y`/`text`/timing, so
 *     applying one to a caption you dragged into place leaves it there.
 *   • `CAPTION_STYLE_FIELDS` is the ONE list. Copy/paste-style and the presets
 *     both read it, so a new typography knob can't be added to the panel and
 *     silently dropped by the clipboard (which is exactly what happened to
 *     outline width, bar opacity, alignment and karaoke).
 */
import {
	DEFAULT_BAR_OPACITY,
	DEFAULT_LINE_HEIGHT,
	DEFAULT_STROKE_WIDTH,
	type MemeTextOverlay
} from './schema';
import { DEFAULT_KARAOKE_COLOR, suggestedKaraokeWindow } from './karaoke';

/** Every field that is appearance rather than placement. */
export const CAPTION_STYLE_FIELDS = [
	'size',
	'color',
	'font',
	'caps',
	'stroke',
	'strokeWidth',
	'strokeColor',
	'lineHeight',
	'bar',
	'barOpacity',
	'barColor',
	'barFull',
	'align',
	'fx',
	'karaoke',
	'karaokeColor'
] as const satisfies ReadonlyArray<keyof MemeTextOverlay>;

export type CaptionStyle = Pick<MemeTextOverlay, (typeof CAPTION_STYLE_FIELDS)[number]>;

/** The style half of an overlay, with the schema defaults filled in. */
export function captionStyleOf(overlay: MemeTextOverlay): CaptionStyle {
	return {
		size: overlay.size,
		color: overlay.color,
		font: overlay.font,
		caps: overlay.caps,
		stroke: overlay.stroke,
		strokeWidth: overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH,
		strokeColor: overlay.strokeColor,
		lineHeight: overlay.lineHeight ?? DEFAULT_LINE_HEIGHT,
		bar: overlay.bar,
		barOpacity: overlay.barOpacity ?? DEFAULT_BAR_OPACITY,
		barColor: overlay.barColor,
		barFull: !!overlay.barFull,
		align: overlay.align ?? 'center',
		fx: overlay.fx ?? 'none',
		karaoke: !!overlay.karaoke,
		karaokeColor: overlay.karaokeColor ?? DEFAULT_KARAOKE_COLOR
	};
}

/** Copy just the style, leaving identity, text, placement and timing alone. */
export function applyCaptionStyle(
	overlay: MemeTextOverlay,
	style: Partial<CaptionStyle>
): MemeTextOverlay {
	return { ...overlay, ...style };
}

export interface CaptionPreset {
	id: string;
	label: string;
	/** One line shown as the chip's tooltip. */
	hint: string;
	style: CaptionStyle;
}

/**
 * Four looks, chosen because they are the ones people mean: the classic meme
 * lockup, a subtitle bar, a karaoke spotlight, and a shouty highlight.
 */
export const CAPTION_PRESETS: readonly CaptionPreset[] = [
	{
		id: 'classic',
		label: 'Classic',
		hint: 'Impact caps with the thick meme outline',
		style: {
			size: 0.1,
			color: '#ffffff',
			font: 'impact',
			caps: true,
			stroke: true,
			strokeWidth: DEFAULT_STROKE_WIDTH,
			lineHeight: DEFAULT_LINE_HEIGHT,
			bar: false,
			barOpacity: DEFAULT_BAR_OPACITY,
			barFull: false,
			align: 'center',
			fx: 'none',
			karaoke: false,
			karaokeColor: DEFAULT_KARAOKE_COLOR
		}
	},
	{
		id: 'subtitle',
		label: 'Subtitle',
		hint: 'Lowercase sans on a soft bar, no outline',
		style: {
			size: 0.062,
			color: '#ffffff',
			font: 'sans',
			caps: false,
			stroke: false,
			strokeWidth: DEFAULT_STROKE_WIDTH,
			lineHeight: 1.3,
			bar: true,
			barOpacity: 0.62,
			barFull: false,
			align: 'center',
			fx: 'none',
			karaoke: false,
			karaokeColor: DEFAULT_KARAOKE_COLOR
		}
	},
	{
		id: 'karaoke',
		label: 'Karaoke',
		hint: 'Words light up one at a time as the video plays',
		style: {
			size: 0.088,
			color: '#ffffff',
			font: 'sans',
			caps: false,
			stroke: true,
			strokeWidth: DEFAULT_STROKE_WIDTH,
			lineHeight: 1.15,
			bar: false,
			barOpacity: DEFAULT_BAR_OPACITY,
			barFull: false,
			align: 'center',
			fx: 'none',
			karaoke: true,
			karaokeColor: DEFAULT_KARAOKE_COLOR
		}
	},
	{
		id: 'punch',
		label: 'Punch',
		hint: 'Caps in highlight yellow with a pop entrance',
		style: {
			size: 0.11,
			color: '#fde047',
			font: 'impact',
			caps: true,
			stroke: true,
			strokeWidth: 0.11,
			lineHeight: 0.95,
			bar: false,
			barOpacity: DEFAULT_BAR_OPACITY,
			barFull: false,
			align: 'center',
			fx: 'pop',
			karaoke: false,
			karaokeColor: DEFAULT_KARAOKE_COLOR
		}
	}
];

export function captionPresetOf(id: string): CaptionPreset | null {
	return CAPTION_PRESETS.find((preset) => preset.id === id) ?? null;
}

/**
 * The patch to apply for a preset. A preset that turns karaoke on also hands
 * the caption a window when it has none — otherwise there is nothing to pace
 * and the preset would look like it did nothing at all.
 */
export function captionPresetPatch(
	preset: CaptionPreset,
	overlay: Pick<MemeTextOverlay, 'text' | 'startMs' | 'endMs'>
): Partial<CaptionStyle> & { startMs?: number; endMs?: number } {
	return ensureKaraokeWindow(overlay, {
		...preset.style,
		// Presets are complete looks: a custom edge/fill from the previous
		// style would otherwise survive and make the preset look wrong.
		strokeColor: undefined,
		barColor: undefined
	});
}

/**
 * Give a karaoke-turning patch a window when the caption has none. Shared by
 * the presets and by paste-style, which can also carry `karaoke: true` onto a
 * caption that was never timed.
 */
export function ensureKaraokeWindow(
	overlay: Pick<MemeTextOverlay, 'text' | 'startMs' | 'endMs'>,
	patch: Partial<CaptionStyle> & { startMs?: number; endMs?: number }
): Partial<CaptionStyle> & { startMs?: number; endMs?: number } {
	if (patch.karaoke && overlay.startMs === undefined) {
		const window = suggestedKaraokeWindow(overlay.text, overlay.startMs, overlay.endMs);
		patch.startMs = window.startMs;
		patch.endMs = window.endMs;
	}
	return patch;
}

/**
 * Copy one caption's look onto EVERY other caption — the "make them all match"
 * action. Placement, text and timing stay per-caption (each keeps where and
 * when it appears); only the appearance travels. A karaoke source hands each
 * untimed target a window, same as a preset would.
 */
export function applyStyleToAll(overlays: MemeTextOverlay[], sourceId: string): MemeTextOverlay[] {
	const source = overlays.find((overlay) => overlay.id === sourceId);
	if (!source) return overlays;
	const style = captionStyleOf(source);
	return overlays.map((overlay) => {
		if (overlay.id === sourceId) return overlay;
		// Fresh copy per target: `ensureKaraokeWindow` writes into the patch.
		return { ...overlay, ...ensureKaraokeWindow(overlay, { ...style }) };
	});
}
