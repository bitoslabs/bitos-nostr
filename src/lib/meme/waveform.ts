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
