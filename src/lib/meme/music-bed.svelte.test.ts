import { describe, expect, it } from 'vitest';
import { mixBuffers, musicBedBuffer } from './music-bed';

/**
 * The offline half of the music bed: filling a real AudioBuffer to the export
 * length (looping when asked) and summing it under the cue sheet. The pure fill
 * maths is covered in music-bed.test.ts; this pins the AudioBuffer plumbing the
 * exporter actually calls.
 */
const OfflineCtx = window.OfflineAudioContext;

function dcPcm(seconds: number, value: number, rate = 44100): Float32Array {
	return new Float32Array(Math.round(seconds * rate)).fill(value);
}

describe('musicBedBuffer', () => {
	it('fills the export length, looping the source', async () => {
		const buffer = await musicBedBuffer(
			dcPcm(1, 0.2),
			44100,
			2,
			{ soundId: 'x', gain: 1, loop: true },
			OfflineCtx
		);
		expect(buffer).not.toBeNull();
		expect(buffer!.length).toBe(88200);
		const data = buffer!.getChannelData(0);
		// Second second is the looped copy of the first, not silence.
		expect(data[44100]).toBeGreaterThan(0.1);
		// The fade pulls both edges down.
		expect(Math.abs(data[0]!)).toBeLessThan(0.02);
		expect(Math.abs(data[88199]!)).toBeLessThan(0.02);
	}, 15_000);

	it('leaves silence after a non-looping bed ends', async () => {
		const buffer = await musicBedBuffer(
			dcPcm(1, 0.2),
			44100,
			2,
			{ soundId: 'x', gain: 1, loop: false },
			OfflineCtx
		);
		const data = buffer!.getChannelData(0);
		expect(data[44100]).toBe(0);
		expect(data[70000]).toBe(0);
	}, 15_000);

	it('applies the level', async () => {
		const buffer = await musicBedBuffer(
			dcPcm(1, 0.4),
			44100,
			1,
			{ soundId: 'x', gain: 0.5, loop: true },
			OfflineCtx
		);
		const data = buffer!.getChannelData(0);
		// Mid-buffer, past the fade: 0.4 × 0.5.
		expect(data[22050]).toBeCloseTo(0.2, 3);
	}, 15_000);

	it('returns null for unusable input', async () => {
		expect(
			await musicBedBuffer(
				new Float32Array(0),
				44100,
				2,
				{ soundId: 'x', gain: 1, loop: true },
				OfflineCtx
			)
		).toBeNull();
		expect(
			await musicBedBuffer(
				dcPcm(1, 0.2),
				44100,
				0,
				{ soundId: 'x', gain: 1, loop: true },
				OfflineCtx
			)
		).toBeNull();
	});
});

describe('mixBuffers', () => {
	it('sums and clamps the bed under the cues', async () => {
		const bed = await musicBedBuffer(
			dcPcm(1, 0.4),
			44100,
			1,
			{ soundId: 'x', gain: 1, loop: true },
			OfflineCtx
		);
		const cueCtx = new OfflineCtx(1, 44100, 44100);
		const cue = cueCtx.createBuffer(1, 44100, 44100);
		cue.getChannelData(0).fill(0.4);
		const mixed = mixBuffers([bed, cue], OfflineCtx)!;
		const data = mixed.getChannelData(0);
		// 0.4 + 0.4 clamps to 1 rather than wrapping.
		expect(data[22050]).toBeCloseTo(0.8, 2);
	}, 15_000);

	it('ignores nulls and returns null with nothing to mix', () => {
		expect(mixBuffers([null, null], OfflineCtx)).toBeNull();
	});
});
