/**
 * Punchline zoom track (Auto Meme follow-through). Suggestions already emit
 * face-anchored zoom windows (ai/suggest `ZoomWindow`); this module turns
 * them into a live, editable timeline track the studio + every export path
 * can consume — closing the "advertised zooms never render" gap.
 *
 * Design mirrors the SFX cue sheet:
 *  - windows live in MEDIA time (ms), exactly like `MemeSfxCue.atMs`, so the
 *    same trim/speed remap (`shiftCuesForExport` convention) applies;
 *  - the track rides RenderOptions as data (no per-path code branches);
 *  - preview derives a CSS-frame (same math as coverRect) so the stage is
 *    WYSIWYG with every export surface.
 */
import type { MediaTransform } from './render';
import type { ZoomWindow } from '$lib/ai/suggest';

export type { ZoomWindow } from '$lib/ai/suggest';

/** Cap mirrors sfx cues (16) — zoom spam reads as a glitch, not a gag. */
export const MAX_ZOOM_WINDOWS = 16;

/** Longest zoom window — beyond this the "punch" becomes a permanent crop. */
export const MAX_ZOOM_WINDOW_MS = 4000;

export function normalizeZoomWindow(raw: unknown): ZoomWindow | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const start = Number(o.startMs);
	const end = Number(o.endMs);
	const factor = Number(o.factor);
	if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(factor)) return null;
	if (end <= start || factor <= 1.001) return null;
	const cx = Number(o.cx);
	const cy = Number(o.cy);
	const startMs = Math.max(0, Math.round(start));
	return {
		startMs,
		// Same soft cap as cue windows: a long hold still exports, never throws.
		// The cap is the window LENGTH — using it as an absolute end truncated
		// every punch that started after 2.5s (and collapsed ones past 4s to a
		// zero-length window that then painted nothing).
		endMs: Math.min(startMs + MAX_ZOOM_WINDOW_MS, Math.max(Math.round(end), startMs + 100)),
		factor: Math.min(4, Math.max(1.001, factor)),
		cx: Number.isFinite(cx) ? Math.min(1, Math.max(0, cx)) : 0.5,
		cy: Number.isFinite(cy) ? Math.min(1, Math.max(0, cy)) : 0.5
	};
}

export function normalizeZoomWindows(raw: unknown): ZoomWindow[] {
	if (!Array.isArray(raw)) return [];
	const rows: ZoomWindow[] = [];
	for (const item of raw.slice(0, MAX_ZOOM_WINDOWS)) {
		const win = normalizeZoomWindow(item);
		if (win) rows.push(win);
	}
	// Sequential, non-overlapping-ish ordered track (stable preview + export).
	return rows
		.sort((a, b) => a.startMs - b.startMs)
		.filter((win, i, all) => {
			if (i === 0) return true;
			return win.startMs >= all[i - 1]!.startMs;
		});
}

/** True when media time `atMs` sits inside the window (start inclusive). */
export function zoomActiveAt(win: ZoomWindow, atMs: number): boolean {
	return atMs >= win.startMs && atMs < win.endMs;
}

/**
 * The media transform a zoom window implies at media time `atMs`: the zoom
 * factor multiplies the cover fit (same as a manual crop/zoom) and the pan
 * aims at the face anchor instead of the frame center. Eases in/out over
 * `easeMs` so the punch reads as motion, not a cut.
 */
export function zoomTransformAt(
	zooms: ZoomWindow[],
	atMs: number,
	easeMs = 140
): MediaTransform | undefined {
	for (const win of zooms) {
		if (!zoomActiveAt(win, atMs)) continue;
		const span = Math.max(200, win.endMs - win.startMs);
		const raw = Math.min(1, Math.max(0, (atMs - win.startMs) / Math.min(easeMs, span)));
		const eased = raw * raw * (3 - 2 * raw); // smoothstep
		const factor = 1 + (win.factor - 1) * eased;
		// Pan in MediaTransform units: −1…1 of the per-axis overflow. Aiming at
		// an off-center face needs at most half the overflow past center.
		const tx = (win.cx - 0.5) * 2 * eased;
		const ty = (win.cy - 0.5) * 2 * eased;
		return { scale: factor, x: tx, y: ty };
	}
	return undefined;
}

/** Combine the creator's manual framing with a live zoom window: the zoom
 *  multiplies on top of the manual scale; pans sum (manual rides as bias). */
export function composeZoomWithFraming(
	framing: MediaTransform | undefined,
	zoom: MediaTransform | undefined
): MediaTransform {
	const base = framing ?? { scale: 1, x: 0, y: 0 };
	if (!zoom) return base;
	return {
		scale: Math.min(4, base.scale * zoom.scale),
		x: Math.min(1, Math.max(-1, base.x + zoom.x)),
		y: Math.min(1, Math.max(-1, base.y + zoom.y))
	};
}

/*
 * (shiftZoomsForExport + zoomFrameCss removed 2026-08-26: every export path
 * evaluates zooms on the MEDIA clock — the recorder replays source time,
 * GIF paths use the looped media time — so the trim/rate remap these helpers
 * implemented is never needed. The stage preview computes the frame via the
 * same coverRect math as every exporter (MemeStudio mediaFrame), which
 * superseded the CSS mirror.)
 */
