/**
 * Meme "look" presets — one-tap color filters applied to the source media
 * (never the captions). User request 2026-08-23 ("button options: sticker |
 * gif | ...etc").
 *
 * One string, two renderers: every preset's `css` is a standard CSS filter
 * chain used BOTH as the DOM preview (`style="filter:…"`) and the export
 * (`ctx.filter = …` before drawing the media) — so what you see is exactly
 * what gets burned in.
 *
 * IDs (not raw CSS) ride the project schema and drafts; unknown ids degrade
 * to `none`. Browsers without canvas `ctx.filter` (old Safari) get the Look
 * picker disabled rather than a preview/export mismatch.
 */

export interface MemeLook {
	id: string;
	label: string;
	/** CSS filter chain — valid as element style AND CanvasRenderingContext2D.filter. */
	css: string;
}

export const MEME_LOOKS: readonly MemeLook[] = [
	{ id: 'none', label: 'None', css: 'none' },
	{ id: 'mono', label: 'B&W', css: 'grayscale(1)' },
	{ id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.35) brightness(0.92)' },
	{ id: 'sepia', label: 'Sepia', css: 'sepia(0.85) saturate(1.2)' },
	{ id: 'vhs', label: 'VHS', css: 'hue-rotate(-12deg) saturate(1.6) contrast(1.12)' },
	{ id: 'deepfry', label: 'Deep fry', css: 'saturate(3.2) contrast(1.6)' },
	{ id: 'dream', label: 'Dream', css: 'blur(1.2px) brightness(1.12) saturate(1.25)' },
	{ id: 'invert', label: 'Invert', css: 'invert(1)' }
] as const;

export type MemeLookId =
	'none' | 'mono' | 'noir' | 'sepia' | 'vhs' | 'deepfry' | 'dream' | 'invert';

const LOOK_IDS = new Set<string>(MEME_LOOKS.map((look) => look.id));

/** Tolerant reader for schema/draft/relay data — unknown ⇒ `none`. */
export function memeLookOf(raw: unknown): MemeLookId {
	return typeof raw === 'string' && LOOK_IDS.has(raw) ? (raw as MemeLookId) : 'none';
}

/** The CSS filter chain for an id (always non-empty; `none` for no filter). */
export function memeLookCss(raw: unknown): string {
	const id = memeLookOf(raw);
	return MEME_LOOKS.find((look) => look.id === id)?.css ?? 'none';
}

/** Value a filter function has when it does nothing (identity). */
const FILTER_IDENTITY: Record<string, number> = {
	grayscale: 0,
	sepia: 0,
	invert: 0,
	blur: 0,
	'backdrop-blur': 0,
	opacity: 1,
	brightness: 1,
	contrast: 1,
	saturate: 1,
	'hue-rotate': 0
};

/**
 * Scale one filter chain toward no-op.
 *
 * A full-strength preset is a stylistic decision the creator often wants at
 * half strength ("Deep fry" at 100% is a novelty, at 40% it grades the shot).
 * Each `fn(value)` becomes `identity + (value - identity) × k` — so
 * `saturate(3.2) contrast(1.6)` at 0.5 is `saturate(2.1) contrast(1.3)` and
 * `grayscale(1)` at 0.5 is `grayscale(0.5)`, which is exactly how browsers
 * blend the same chain. Unknown functions are scaled by multiplying the number
 * (or left untouched when it has no number).
 */
export function scaleFilterChain(css: string, intensity: number): string {
	const k = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 1;
	if (css === 'none' || !css.trim()) return 'none';
	if (k === 1) return css;
	const out: string[] = [];
	for (const match of css.matchAll(/([a-z-]+)\(([^)]+)\)/gi)) {
		const fn = match[1]!.toLowerCase();
		const raw = match[2]!.trim();
		const parsed = /^(-?\d*\.?\d+)([a-z%]*)$/i.exec(raw);
		if (!parsed) continue; // calc()/var() — cannot scale, so drop at partial strength
		const value = Number(parsed[1]);
		const unit = parsed[2] ?? '';
		const identity = FILTER_IDENTITY[fn] ?? 0;
		const scaled = identity + (value - identity) * k;
		const rounded = Number(scaled.toFixed(3));
		// A component that landed on its identity adds nothing — drop it so the
		// string stays minimal (and `none` when everything did).
		if (Math.abs(rounded - identity) < 0.005) continue;
		out.push(`${fn}(${rounded}${unit})`);
	}
	return out.length ? out.join(' ') : 'none';
}

/**
 * The look as it should actually be applied: preset chain scaled by the
 * creator's intensity (0–1). Missing/1 means "full strength", the historical
 * behaviour, so old projects render byte-identically.
 */
export function memeLookCssAt(raw: unknown, intensity?: number | null): string {
	const css = memeLookCss(raw);
	const k = intensity === undefined || intensity === null ? 1 : intensity;
	return scaleFilterChain(css, k);
}

/** Tolerant reader for a stored look strength — junk ⇒ 1 (full strength). */
export function memeLookIntensityOf(raw: unknown): number {
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value)) return 1;
	return Math.min(1, Math.max(0, value));
}

/** Can this browser burn looks into exports? (canvas filter support) */
export function canvasFiltersSupported(): boolean {
	if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return false;

	try {
		const canvas =
			typeof OffscreenCanvas !== 'undefined'
				? new OffscreenCanvas(1, 1)
				: document.createElement('canvas');
		const context = canvas.getContext('2d');
		if (!context) return false;

		// `filter` is an accessor in some browsers. Reading it from
		// CanvasRenderingContext2D.prototype causes an Illegal invocation;
		// always probe it on a real context instead.
		const previous = context.filter;
		context.filter = 'grayscale(1)';
		const supported = context.filter === 'grayscale(1)';
		context.filter = previous;
		return supported;
	} catch {
		return false;
	}
}
