/**
 * Waveform peak extraction for the cue trim editor. Pure maths — the component
 * renders these buckets, tests can feed synthetic samples.
 */
export interface PeakSet {
	/** 0–1 amplitude per bucket, averaged over the bucket's samples. */
	peaks: Float32Array;
	/** Seconds of audio represented (sample count / rate). */
	durationSec: number;
}

/**
 * Bucket mono PCM into `buckets` peak values (0–1). Uses the max absolute
 * sample per bucket (better than RMS for spotting transients while trimming).
 */
export function peaksFromSamples(samples: Float32Array, sampleRate: number, buckets = 96): PeakSet {
	const count = Math.max(1, Math.floor(buckets));
	const peaks = new Float32Array(count);
	if (!samples.length || !(sampleRate > 0)) return { peaks, durationSec: 0 };
	const perBucket = samples.length / count;
	let loudest = 0;
	for (let bucket = 0; bucket < count; bucket++) {
		const start = Math.floor(bucket * perBucket);
		const end = Math.min(samples.length, Math.floor((bucket + 1) * perBucket));
		let peak = 0;
		for (let i = start; i < end; i++) {
			const value = Math.abs(samples[i]!);
			if (value > peak) peak = value;
		}
		peaks[bucket] = peak;
		if (peak > loudest) loudest = peak;
	}
	// Normalize so quiet sounds are still visible in the strip.
	if (loudest > 0.0001) {
		for (let i = 0; i < count; i++) peaks[i] = Math.min(1, peaks[i]! / loudest);
	}
	return { peaks, durationSec: samples.length / sampleRate };
}

/** Fraction (0–1) of the clip the cue actually plays after its length cut. */
export function playedFraction(naturalSec: number, cutMs: number | undefined): number {
	if (!(naturalSec > 0)) return 1;
	if (!cutMs) return 1;
	return Math.min(1, Math.max(0, cutMs / 1000 / naturalSec));
}

/** A visible slice of a sound, in seconds. */
export interface TimeWindow {
	start: number;
	end: number;
}

/**
 * Visible window for the cue trim strip. `zoomed` focuses on the current
 * trim window with a small margin (so a 2-minute sound can be trimmed to the
 * frame); otherwise the whole sound shows. Always clamped to [0, natural].
 */
export function trimViewWindow(
	naturalSec: number,
	inSec: number,
	outSec: number,
	zoomed: boolean,
	marginSec = 0.25
): { start: number; end: number } {
	if (!(naturalSec > 0)) return { start: 0, end: 0 };
	if (!zoomed) return { start: 0, end: naturalSec };
	const start = Math.max(0, Math.min(inSec, outSec) - marginSec);
	const end = Math.min(naturalSec, Math.max(inSec, outSec) + marginSec);
	// Never zoom past a usable minimum span (a zero-length trim still shows
	// context around it).
	if (end - start >= 0.4) return { start, end };
	const mid = (start + end) / 2;
	const half = 0.2;
	return {
		start: Math.max(0, Math.min(mid - half, naturalSec - half * 2)),
		end: Math.min(naturalSec, Math.max(mid + half, half * 2))
	};
}

/**
 * Window the zoom button opens. It fits the trim when that is a small part of
 * the sound; when the trim covers most of it (the common "pick a spot in a
 * 2-minute track" case) fitting would show everything again, so open a
 * readable 10% slice around the trim instead and let the user pan.
 */
export function defaultZoomWindow(
	naturalSec: number,
	inSec: number,
	outSec: number,
	marginSec = 0.25
): TimeWindow {
	if (!(naturalSec > 0)) return { start: 0, end: 0 };
	const fitted = trimViewWindow(naturalSec, inSec, outSec, true, marginSec);
	if (fitted.end - fitted.start <= naturalSec * 0.6) return fitted;
	const span = Math.min(naturalSec, Math.max(0.5, naturalSec * 0.1));
	const center = Math.min(naturalSec, Math.max(0, (inSec + outSec) / 2));
	const start = Math.min(Math.max(0, naturalSec - span), Math.max(0, center - span / 2));
	return { start, end: start + span };
}

/** Shift a window by `deltaSec`, keeping its span and staying inside the sound. */
export function panWindow(view: TimeWindow, deltaSec: number, naturalSec: number): TimeWindow {
	const span = Math.max(0, Math.min(naturalSec, view.end - view.start));
	const maxStart = Math.max(0, naturalSec - span);
	const start = Math.min(maxStart, Math.max(0, view.start + deltaSec));
	return { start, end: start + span };
}

/**
 * Scale the window by `factor` (>1 zooms out) while keeping the second under
 * `cursorSec` at the same pixel — the standard wheel-zoom feel.
 */
export function zoomWindowAt(
	view: TimeWindow,
	cursorSec: number,
	factor: number,
	naturalSec: number,
	minSpanSec = 0.25
): TimeWindow {
	const span = Math.max(1e-3, view.end - view.start);
	const minSpan = Math.min(minSpanSec, naturalSec);
	const next = Math.min(naturalSec, Math.max(minSpan, span * factor));
	const ratio = Math.min(1, Math.max(0, (cursorSec - view.start) / span));
	const start = Math.min(Math.max(0, naturalSec - next), Math.max(0, cursorSec - next * ratio));
	return { start, end: Math.min(naturalSec, start + next) };
}
