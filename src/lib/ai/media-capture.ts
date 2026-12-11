/**
 * Frame + audio capture shared by both studio shells.
 *
 * These run only after the creator enabled the matching consent scope; the
 * callers check that, not this module.
 */
import { encodeWav, MAX_VIDEO_SOUND_SECONDS, monoMix, trimTo } from '$lib/meme/sound-from-video';
import type { StudioAudioClip } from './tools/host';

/** Base64 without a data: prefix (the service expects raw base64). */
export function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

/** Downscale a bitmap into a JPEG data URL. */
export function bitmapToJpegDataUrl(bitmap: ImageBitmap, maxSide = 512): string | null {
	const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	return canvas.toDataURL('image/jpeg', 0.72);
}

/** Decode a media blob and return a bounded mono WAV clip. */
export async function audioBlobToClip(blob: Blob): Promise<StudioAudioClip | null> {
	let ctx: AudioContext | null = null;
	try {
		ctx = new AudioContext();
		const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
		if (!buffer.length) return null;
		const channels: Float32Array[] = [];
		for (let c = 0; c < buffer.numberOfChannels; c += 1) {
			channels.push(buffer.getChannelData(c).slice());
		}
		const mono = trimTo(monoMix(channels), buffer.sampleRate, MAX_VIDEO_SOUND_SECONDS);
		const wav = encodeWav(mono, buffer.sampleRate);
		return {
			base64: bytesToBase64(wav),
			mimeType: 'audio/wav',
			fileName: 'studio-clip.wav',
			durationSec: mono.length / buffer.sampleRate
		};
	} catch {
		return null;
	} finally {
		void ctx?.close().catch(() => undefined);
	}
}
