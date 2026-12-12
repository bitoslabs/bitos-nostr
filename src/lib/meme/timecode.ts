/**
 * Frame-accurate time for the studio's playhead.
 *
 * A meme is often a single reaction frame: "the moment the eyebrow goes up"
 * is one frame, and the studio's clock used to be a decimal second (`12.3s`)
 * with ±0.1s nudges. That is three frames of error at 30fps, so trimming a
 * video meme by eye could never be repeatable. This module is the one place
 * that knows what a frame is: the display (`mm:ss.ff`), the snapping rule, and
 * the step arithmetic the transport buttons and keyboard share.
 *
 * The frame rate is the EXPORT rate (Settings → Media & uploads → video fps).
 * Preview and scrub use the same grid the recorder paints on, so what the
 * creator stops on is what lands in the file.
 */

export const DEFAULT_FPS = 30;
/** Beyond this a "frame" is not a frame — clamp bad/absent values. */
export const MAX_FPS = 120;

/** Coerce a stored/settings value into a usable integer frame rate. */
export function normalizeFps(fps: number | null | undefined): number {
	if (!fps || !Number.isFinite(fps) || fps <= 0) return DEFAULT_FPS;
	return Math.min(MAX_FPS, Math.max(1, Math.round(fps)));
}

/** Length of one frame in seconds. */
export function frameDurationSec(fps?: number | null): number {
	return 1 / normalizeFps(fps);
}

function pad2(value: number): string {
	return String(value).padStart(2, '0');
}

/**
 * `mm:ss.ff` — `ff` counts frames INSIDE the second (00 … fps-1), the same
 * convention NLEs use. Values are rounded to the nearest frame first, so
 * 1.999s at 30fps reads `00:02.00` instead of `00:01.30`.
 */
export function formatTimecode(sec: number, fps?: number | null): string {
	const rate = normalizeFps(fps);
	const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
	const totalFrames = Math.round(safe * rate);
	const frames = totalFrames % rate;
	const totalSeconds = Math.floor(totalFrames / rate);
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return `${pad2(minutes)}:${pad2(seconds)}.${pad2(frames)}`;
}

/** Nearest frame boundary to `sec` (the value a cut should land on). */
export function snapToFrame(sec: number, fps?: number | null): number {
	const rate = normalizeFps(fps);
	const safe = Number.isFinite(sec) ? sec : 0;
	return Math.round(safe * rate) / rate;
}

/**
 * Step `delta` frames from `sec`, staying on the frame grid. Snapping first
 * means a scrub that stopped mid-frame still lands on a clean boundary after
 * one click (no accumulating drift from repeated 1/30 additions).
 */
export function stepFrames(sec: number, delta: number, fps?: number | null): number {
	const rate = normalizeFps(fps);
	const safe = Number.isFinite(sec) ? sec : 0;
	const frame = Math.round(safe * rate) + Math.round(delta);
	return Math.max(0, frame) / rate;
}

/**
 * Short duration for UI chips (`3.4s`, `12s`, `1:05`). Unlike the timecode
 * this stays human: captions and cue lists do not need frames.
 */
export function formatShortDuration(sec: number): string {
	const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
	if (safe >= 60) {
		const minutes = Math.floor(safe / 60);
		const seconds = Math.floor(safe % 60);
		return `${minutes}:${pad2(seconds)}`;
	}
	return `${safe.toFixed(1)}s`;
}
