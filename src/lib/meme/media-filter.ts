/**
 * Manual colour adjust — the correction dials that sit next to the preset
 * "looks". A look is a stylistic grade; brightness/contrast/saturation are the
 * fix-up a creator reaches for when the source is flat or blown out. Both end
 * up in ONE CSS filter string that the stage preview and the export canvas
 * (`ctx.filter`) share, so the dials can never disagree with the file.
 *
 * Neutral values are 1 (identity), so an untouched project composes to the
 * same string as before this module existed.
 */

export interface MemeAdjust {
	/** 0.5–1.5, 1 = untouched. */
	brightness: number;
	/** 0.5–1.5, 1 = untouched. */
	contrast: number;
	/** 0–2, 1 = untouched (0 is a greyscale source, 2 is punchy). */
	saturation: number;
}

export const DEFAULT_ADJUST: MemeAdjust = { brightness: 1, contrast: 1, saturation: 1 };

/** Slider bounds, shared by both shells so the ranges never drift. */
export const ADJUST_RANGE = {
	brightness: { min: 0.5, max: 1.5, step: 0.01 },
	contrast: { min: 0.5, max: 1.5, step: 0.01 },
	saturation: { min: 0, max: 2, step: 0.01 }
} as const;

function clamp(value: unknown, min: number, max: number, fallback: number): number {
	const parsed = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(parsed)) return fallback;
	return Math.min(max, Math.max(min, parsed));
}

/** Tolerant reader for slots/drafts/remix payloads — junk ⇒ neutral. */
export function normalizeAdjust(raw: unknown): MemeAdjust {
	if (!raw || typeof raw !== 'object') return { ...DEFAULT_ADJUST };
	const a = raw as Record<string, unknown>;
	return {
		brightness: clamp(a.brightness, ADJUST_RANGE.brightness.min, ADJUST_RANGE.brightness.max, 1),
		contrast: clamp(a.contrast, ADJUST_RANGE.contrast.min, ADJUST_RANGE.contrast.max, 1),
		saturation: clamp(a.saturation, ADJUST_RANGE.saturation.min, ADJUST_RANGE.saturation.max, 1)
	};
}

/** Is this adjust a no-op (so previews/exports can skip it entirely)? */
export function isNeutralAdjust(adjust: MemeAdjust): boolean {
	return (
		Math.abs(adjust.brightness - 1) < 0.005 &&
		Math.abs(adjust.contrast - 1) < 0.005 &&
		Math.abs(adjust.saturation - 1) < 0.005
	);
}

/** The adjust's own contribution to a filter chain ('none' when neutral). */
export function adjustFilterCss(adjust: MemeAdjust): string {
	if (isNeutralAdjust(adjust)) return 'none';
	const parts: string[] = [];
	if (Math.abs(adjust.brightness - 1) >= 0.005)
		parts.push(`brightness(${round(adjust.brightness)})`);
	if (Math.abs(adjust.contrast - 1) >= 0.005) parts.push(`contrast(${round(adjust.contrast)})`);
	if (Math.abs(adjust.saturation - 1) >= 0.005) parts.push(`saturate(${round(adjust.saturation)})`);
	return parts.length ? parts.join(' ') : 'none';
}

function round(value: number): number {
	return Number(value.toFixed(3));
}

/**
 * The filter the media should actually wear: the (already intensity-scaled)
 * look chain followed by the manual correction. Order matters — the grade is
 * applied first, then the fix-up, which is how a colourist would stack them.
 */
export function composeMediaFilter(lookChain: string, adjust: MemeAdjust): string {
	const look = lookChain && lookChain !== 'none' ? lookChain.trim() : '';
	const fix = adjustFilterCss(adjust);
	if (!look && fix === 'none') return 'none';
	if (!look) return fix;
	if (fix === 'none') return look;
	return `${look} ${fix}`;
}
