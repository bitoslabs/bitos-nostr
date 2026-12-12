/**
 * Ordered, non-destructive source windows for the expert video timeline.
 * Timeline time is the concatenation of the clip windows; source time remains
 * untouched, which makes split/delete/reorder reversible until export.
 */
import { mediaMsToExportMs, type SpeedWindow } from './speed-track';

export interface VideoClip {
	id: string;
	startSec: number;
	endSec: number;
	/**
	 * Freeze frame: hold the clip's LAST frame for this many seconds before the
	 * next clip plays. It is export-only time — no source second covers it, so
	 * the playhead mapping parks on `endSec` while the hold runs.
	 */
	freezeSec?: number;
	/**
	 * Transition INTO this clip: the picture dips to `dipTo` (black/white) over
	 * the first `dipSec` seconds, then comes back. It overlaps the clip's own
	 * picture rather than consuming extra time, so the export length is
	 * unchanged — the single-source equivalent of a dissolve between cuts.
	 */
	dipSec?: number;
	dipTo?: 'black' | 'white';
	/**
	 * Cross-dissolve INTO this clip: for `dissolveSec` the previous clip's tail
	 * keeps playing underneath while this clip fades in over it. Like the dip it
	 * overlaps picture instead of adding time, so the export length is
	 * unchanged. (The recorder plays the tail on a second element; the clip's
	 * own audio still cuts at the boundary.)
	 */
	dissolveSec?: number;
}

const MIN_CLIP_SEC = 0.1;
/** Longest hold a creator can ask for — a freeze is a beat, not a slideshow. */
export const MAX_FREEZE_SEC = 10;
/** Longest dip: a transition longer than a second is its own shot. */
export const MAX_DIP_SEC = 2;
export type DipColor = 'black' | 'white';
/** Longest dissolve — past this the two shots read as one mush. */
export const MAX_DISSOLVE_SEC = 2;

function id(): string {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
	return `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeVideoClip(
	startSec: number,
	endSec: number,
	freezeSec?: number,
	dip?: { sec?: unknown; to?: unknown; dissolve?: unknown }
): VideoClip | null {
	const start = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
	const end = Number.isFinite(endSec) ? Math.max(start, endSec) : start;
	if (end - start < MIN_CLIP_SEC) return null;
	const clip: VideoClip = { id: id(), startSec: start, endSec: end };
	const freeze = normalizeFreezeSec(freezeSec);
	if (freeze > 0) clip.freezeSec = freeze;
	const dipSec = normalizeDipSec(dip?.sec);
	if (dipSec > 0) {
		clip.dipSec = Math.min(dipSec, end - start);
		if (dip?.to === 'white') clip.dipTo = 'white';
	}
	const dissolveSec = normalizeDissolveSec(dip?.dissolve);
	if (dissolveSec > 0) clip.dissolveSec = Math.min(dissolveSec, end - start);
	return clip;
}

/** Tolerant freeze length: junk/negative ⇒ 0 (no hold), capped at the max. */
export function normalizeFreezeSec(raw: unknown): number {
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value) || value <= 0) return 0;
	return Math.min(MAX_FREEZE_SEC, value);
}

/** Tolerant dip length: junk/negative ⇒ 0 (no transition), capped. */
export function normalizeDipSec(raw: unknown): number {
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value) || value <= 0) return 0;
	return Math.min(MAX_DIP_SEC, value);
}

/** The transition this clip opens with (0 = a hard cut). */
export function clipDipSec(clip: VideoClip): number {
	return normalizeDipSec(clip.dipSec);
}

export function clipDipColor(clip: VideoClip): DipColor {
	return clip.dipTo === 'white' ? 'white' : 'black';
}

/**
 * How much of the dip colour still covers the frame at `sourceSec` (0–1).
 * 1 at the clip's first frame, easing to 0 when the dip ends — so the export
 * and the stage preview agree on the same ramp.
 */
export function dipCoverageAt(
	clip: { startSec: number; dipSec?: number },
	sourceSec: number
): number {
	const dipSec = normalizeDipSec(clip.dipSec);
	if (dipSec <= 0) return 0;
	const elapsed = Math.max(0, sourceSec - clip.startSec);
	if (elapsed >= dipSec) return 0;
	const linear = 1 - elapsed / dipSec;
	// Ease-out: the picture arrives faster than a straight ramp reads on screen.
	return Math.min(1, Math.max(0, linear * linear));
}

/** Tolerant dissolve length: junk/negative ⇒ 0 (a hard cut), capped. */
export function normalizeDissolveSec(raw: unknown): number {
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value) || value <= 0) return 0;
	return Math.min(MAX_DISSOLVE_SEC, value);
}

/** The dissolve this clip opens with (0 = hard cut). */
export function clipDissolveSec(clip: VideoClip): number {
	return normalizeDissolveSec(clip.dissolveSec);
}

/**
 * How much of the INCOMING picture covers the previous clip's tail at
 * `sourceSec` (0–1). Linear on purpose: a dissolve is a straight mix, and the
 * recorder paints the previous frame at `1 - coverage` under it.
 */
export function dissolveCoverageAt(
	clip: { startSec: number; dissolveSec?: number },
	sourceSec: number
): number {
	const dur = normalizeDissolveSec(clip.dissolveSec);
	if (dur <= 0) return 0;
	const elapsed = Math.max(0, sourceSec - clip.startSec);
	if (elapsed >= dur) return 1;
	return Math.min(1, Math.max(0, elapsed / dur));
}

/** The hold this clip adds to the export clock. */
export function clipFreezeSec(clip: VideoClip): number {
	return normalizeFreezeSec(clip.freezeSec);
}

export function clipDuration(clip: VideoClip): number {
	return Math.max(0, clip.endSec - clip.startSec);
}

export function clipsDuration(clips: VideoClip[]): number {
	return clips.reduce((total, clip) => total + clipDuration(clip), 0);
}

/** Export length of a clip BEFORE speed ramps: its source window + its hold. */
function clipSpanSec(clip: VideoClip): number {
	return clipDuration(clip) + clipFreezeSec(clip);
}

/** Find the source timestamp corresponding to an output-timeline timestamp. */
export function sourceTimeAt(
	clips: VideoClip[],
	timelineSec: number
): {
	clipIndex: number;
	sourceSec: number;
} | null {
	let remaining = Math.max(0, timelineSec);
	for (let i = 0; i < clips.length; i++) {
		const clip = clips[i]!;
		const span = clipSpanSec(clip);
		if (remaining <= span || i === clips.length - 1) {
			// Inside the hold the answer is the clip's last frame, which the
			// min() clamp already produces.
			return { clipIndex: i, sourceSec: Math.min(clip.endSec, clip.startSec + remaining) };
		}
		remaining -= span;
	}
	return null;
}

/**
 * Inverse of sourceTimeAt: the output-timeline timestamp for a source second.
 * Clips may be in ANY order (expert mode reorders them), so this walks the
 * list accumulating durations instead of assuming ascending source order.
 * Source ranges the cut deleted resolve to the timeline position where the
 * next clip (by source time) starts, so a playhead passing through a gap parks
 * on the cut instead of running backwards.
 */
export function timelineTimeAt(clips: VideoClip[], sourceSec: number): number {
	let offset = 0;
	let nextOffset: number | null = null;
	let nextStart = Infinity;
	for (const clip of clips) {
		const duration = clipDuration(clip);
		const freeze = clipFreezeSec(clip);
		if (sourceSec >= clip.startSec && sourceSec <= clip.endSec) {
			// The clip's final second is also the held frame, so it maps to the
			// START of the hold (offset + duration) — never past it.
			return offset + (sourceSec - clip.startSec);
		}
		if (clip.startSec >= sourceSec && clip.startSec < nextStart) {
			nextStart = clip.startSec;
			nextOffset = offset;
		}
		offset += duration + freeze;
	}
	return nextOffset ?? offset;
}

/** Which clip is playing at an output-timeline second (list index). Used to
 *  advance playback in LIST order — a reordered sequence doesn't follow the
 *  source clock, so "the clip after this source second" is the wrong guess. */
export function clipIndexAtTimeline(clips: VideoClip[], timelineSec: number): number {
	let offset = 0;
	for (let i = 0; i < clips.length; i++) {
		const span = clipSpanSec(clips[i]!);
		if (timelineSec <= offset + span + 0.001) return i;
		offset += span;
	}
	return Math.max(0, clips.length - 1);
}

/** Split a clip at output-timeline time. Returns the original array when the
 * point lies on an edge or outside the sequence. */ export function splitClipAt(
	clips: VideoClip[],
	timelineSec: number
): VideoClip[] {
	let offset = 0;
	for (let i = 0; i < clips.length; i++) {
		const clip = clips[i]!;
		const duration = clipDuration(clip);
		const local = timelineSec - offset;
		if (local > MIN_CLIP_SEC && local < duration - MIN_CLIP_SEC) {
			const cut = clip.startSec + local;
			return [
				...clips.slice(0, i),
				{ ...clip, endSec: cut },
				{ id: id(), startSec: cut, endSec: clip.endSec },
				...clips.slice(i + 1)
			];
		}
		offset += duration;
	}
	return clips;
}

export function removeClip(clips: VideoClip[], clipId: string): VideoClip[] {
	return clips.filter((clip) => clip.id !== clipId);
}

export function moveClip(clips: VideoClip[], clipId: string, direction: -1 | 1): VideoClip[] {
	const index = clips.findIndex((clip) => clip.id === clipId);
	const target = index + direction;
	if (index < 0 || target < 0 || target >= clips.length) return clips;
	const next = [...clips];
	const [clip] = next.splice(index, 1);
	next.splice(target, 0, clip!);
	return next;
}

/* ------------------------------------------------------------------ *
 * Export
 *
 * The expert timeline is only real if the recorder replays the same
 * windows in the same order — otherwise a split/delete/reorder would show
 * in the preview and silently vanish from the file.
 * ------------------------------------------------------------------ */

/** Shortest window the recorder will play — below this a seek costs more
 *  wall-clock than the frames are worth. */
const MIN_EXPORT_WINDOW_SEC = 0.05;

/** Windows the recorder must play, clamped to the source length. */
export function clipExportWindows(
	clips: VideoClip[],
	durationSec: number
): Array<{
	startSec: number;
	endSec: number;
	freezeSec?: number;
	dipSec?: number;
	dipTo?: DipColor;
}> {
	const limit = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : Infinity;
	const windows: Array<{
		startSec: number;
		endSec: number;
		freezeSec?: number;
		dipSec?: number;
		dipTo?: DipColor;
		dissolveSec?: number;
	}> = [];
	for (const clip of clips) {
		const startSec = Math.max(0, Math.min(clip.startSec, limit));
		const endSec = Math.min(clip.endSec, limit);
		if (endSec - startSec < MIN_EXPORT_WINDOW_SEC) continue;
		const freezeSec = clipFreezeSec(clip);
		const dipSec = clipDipSec(clip);
		const dissolveSec = clipDissolveSec(clip);
		windows.push({
			startSec,
			endSec,
			...(freezeSec > 0 ? { freezeSec } : {}),
			...(dipSec > 0 ? { dipSec, dipTo: clipDipColor(clip) } : {}),
			...(dissolveSec > 0 ? { dissolveSec } : {})
		});
	}
	return windows;
}

/** Length of one window on the export clock, after the speed ramps inside it
 *  and the base playback rate. Ramps are integrated as a DIFFERENCE of the
 *  media-time curve so a clip that starts mid-ramp is measured from its own
 *  start (integrating from 0 would count the deleted lead-in). */
function windowExportSec(
	startSec: number,
	endSec: number,
	speedWindows: SpeedWindow[],
	rate: number
): number {
	const start = mediaMsToExportMs(speedWindows, Math.max(0, startSec) * 1000);
	const end = mediaMsToExportMs(speedWindows, Math.max(0, endSec) * 1000);
	return Math.max(0, (end - start) / 1000) / rate;
}

/** Total export length of a clip sequence (video + cue audio share it). */
export function clipsExportDurationSec(
	clips: VideoClip[],
	speedWindows: SpeedWindow[] = [],
	playbackRate = 1
): number {
	const rate = playbackRate || 1;
	let total = 0;
	for (const clip of clips)
		total += windowExportSec(clip.startSec, clip.endSec, speedWindows, rate) + clipFreezeSec(clip);
	return total;
}

/** Where a source second lands on the export clock, or `null` when the clip
 *  sequence deleted it. Used to move cue audio onto the concatenated
 *  timeline so a sound still fires on the frame it was placed on. */
export function clipExportSec(
	clips: VideoClip[],
	speedWindows: SpeedWindow[],
	playbackRate: number,
	sourceSec: number
): number | null {
	const rate = playbackRate || 1;
	let offset = 0;
	for (const clip of clips) {
		if (sourceSec >= clip.startSec && sourceSec <= clip.endSec) {
			return offset + windowExportSec(clip.startSec, sourceSec, speedWindows, rate);
		}
		offset += windowExportSec(clip.startSec, clip.endSec, speedWindows, rate) + clipFreezeSec(clip);
	}
	// Source second lives in one of the cuts — nothing plays it.
	return null;
}

/** Retime cue-style items (media ms) onto the clip export timeline, dropping
 *  the ones that were cut out. */
export function retimeCuesToClips<T extends { atMs: number }>(
	items: T[],
	clips: VideoClip[],
	speedWindows: SpeedWindow[] = [],
	playbackRate = 1
): T[] {
	const out: T[] = [];
	for (const item of items) {
		const at = clipExportSec(clips, speedWindows, playbackRate, Math.max(0, item.atMs) / 1000);
		if (at === null) continue;
		out.push({ ...item, atMs: Math.round(at * 1000) });
	}
	return out;
}

/**
 * Map a media-time window onto the sequence ruler (for timeline bars). Frames
 * the item's first played second and its last played second as one span — a
 * window that straddles a cut is drawn across it, since the ruler shows one
 * bar per item. `null` when every second of the window was cut away.
 */
export function projectMediaWindowThroughClips<T extends { startMs?: number; endMs?: number }>(
	item: T,
	clips: VideoClip[],
	sourceDurationMs = 0
): T | null {
	const fallbackEndSec =
		sourceDurationMs > 0 ? sourceDurationMs / 1000 : (clips[clips.length - 1]?.endSec ?? 0);
	const startSec = Math.max(0, (item.startMs ?? 0) / 1000);
	const endSec = Math.max(startSec + 0.001, (item.endMs ?? fallbackEndSec * 1000) / 1000);
	let offset = 0;
	let firstExport: number | null = null;
	let lastExport: number | null = null;
	for (const clip of clips) {
		const from = Math.max(clip.startSec, startSec);
		const to = Math.min(clip.endSec, endSec);
		if (to > from) {
			if (firstExport === null) firstExport = offset + (from - clip.startSec);
			lastExport = offset + (to - clip.startSec);
		}
		offset += clip.endSec - clip.startSec + clipFreezeSec(clip);
	}
	if (firstExport === null || lastExport === null) return null;
	return { ...item, startMs: Math.round(firstExport * 1000), endMs: Math.round(lastExport * 1000) };
}
