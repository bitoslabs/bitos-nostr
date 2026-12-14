/**
 * Music bed — one looping library sound mixed UNDER the cue sheet, so a meme can
 * have background music instead of only one-shot cues. The bed is a per-project
 * setting (sound id + level + loop), not a timeline event: it starts with the
 * export and runs to the end, which is what "background music" means.
 *
 * Pure PCM here so the fill/loop/fade maths is testable without an AudioContext;
 * `musicBedBuffer` wraps the result in an AudioBuffer offline.
 */

export interface MusicBedSettings {
	/** Library sound id (rendered through the shared sound store). */
	soundId: string;
	/** 0–1, multiplied into every bed sample. */
	gain: number;
	/** Loop the sound to fill the export, or play it once from t=0. */
	loop: boolean;
}

export const DEFAULT_BED_GAIN = 0.6;
/** Edge fades keep a looped bed from clicking at the seam and at the end. */
export const BED_FADE_SEC = 0.35;

export function normalizeBedGain(raw: unknown): number {
	const value = typeof raw === 'number' ? raw : Number(raw);
	if (!Number.isFinite(value)) return DEFAULT_BED_GAIN;
	return Math.min(1, Math.max(0, value));
}

/**
 * Fill `targetLength` samples from `source`, wrapping when `loop` is on and
 * trailing silence otherwise. `sourceRate` may differ from `targetRate`; the
 * nearest-sample resample is fine for background music and keeps this pure.
 */
export function fillBedSamples(
	source: Float32Array,
	sourceRate: number,
	targetLength: number,
	targetRate: number,
	options: { loop: boolean; gain: number; fadeSec?: number }
): Float32Array {
	const out = new Float32Array(Math.max(0, targetLength));
	if (!source.length || !targetLength || !(sourceRate > 0) || !(targetRate > 0)) return out;
	const ratio = sourceRate / targetRate;
	const fade = Math.max(0, options.fadeSec ?? BED_FADE_SEC);
	const fadeSamples = Math.min(Math.floor(fade * targetRate), Math.floor(targetLength / 2));
	for (let i = 0; i < targetLength; i++) {
		const rawIndex = Math.floor(i * ratio);
		// Wrap for a loop; stop at the end of the source otherwise.
		if (rawIndex >= source.length && !options.loop) break;
		const sourceIndex = options.loop ? rawIndex % source.length : rawIndex;
		let value = source[sourceIndex]! * options.gain;
		// Fade in from the start and out at the end of the whole bed.
		if (fadeSamples > 0) {
			if (i < fadeSamples) value *= i / fadeSamples;
			const tail = targetLength - 1 - i;
			if (tail < fadeSamples) value *= tail / fadeSamples;
		}
		out[i] = value;
	}
	return out;
}

/** The bed as an AudioBuffer sized to the export (mono, offline rate). */
export async function musicBedBuffer(
	pcm: Float32Array,
	sampleRate: number,
	durationSec: number,
	settings: MusicBedSettings,
	offlineCtor: typeof OfflineAudioContext
): Promise<AudioBuffer | null> {
	if (!pcm.length || !(durationSec > 0) || !(sampleRate > 0)) return null;
	const rate = 44100;
	const length = Math.max(1, Math.ceil(durationSec * rate));
	const ctx = new offlineCtor(1, length, rate);
	const buffer = ctx.createBuffer(1, length, rate);
	const filled = fillBedSamples(pcm, sampleRate, length, rate, {
		loop: settings.loop,
		gain: normalizeBedGain(settings.gain)
	});
	// copyToChannel wants an ArrayBuffer-backed view; a fresh one is always that.
	buffer.copyToChannel(new Float32Array(filled), 0);
	return buffer;
}

/** Sum buffers into one (mono), clamped — the bed plus the cue sheet. */
export function mixBuffers(
	buffers: Array<AudioBuffer | null>,
	offlineCtor: typeof OfflineAudioContext
): AudioBuffer | null {
	const usable = buffers.filter((buffer): buffer is AudioBuffer => !!buffer);
	if (!usable.length) return null;
	const rate = usable[0]!.sampleRate;
	const length = Math.max(...usable.map((buffer) => buffer.length));
	const ctx = new offlineCtor(1, length, rate);
	const out = ctx.createBuffer(1, length, rate);
	const channel = out.getChannelData(0);
	for (const buffer of usable) {
		const from = buffer.getChannelData(0);
		for (let i = 0; i < from.length; i++) {
			const sum = channel[i]! + from[i]!;
			channel[i] = sum > 1 ? 1 : sum < -1 ? -1 : sum;
		}
	}
	return out;
}
