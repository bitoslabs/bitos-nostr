import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: true }));

import { MEME_SLOTS_KEY, MAX_MEME_SLOTS, MemeSlotsStore } from './meme-slots.svelte';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (k: string) => memory.get(k) ?? null,
	setItem: (k: string, v: string) => void memory.set(k, v),
	removeItem: (k: string) => memory.delete(k),
	clear: () => memory.clear()
});

function slot(overrides: Record<string, unknown> = {}) {
	return {
		label: 'WIP meme',
		media: null,
		mediaKindValue: 'image' as const,
		overlays: [],
		sfxCues: [],
		imageLayers: [],
		drawingGroups: [],
		caption: 'hello',
		sensitive: false,
		destination: 'bitz' as const,
		lookId: 'none',
		trimStartSec: 0,
		trimEndSec: null,
		playbackRate: 1,
		...overrides
	};
}

describe('meme slots', () => {
	beforeEach(() => {
		memory.clear();
	});

	it('round-trips a slot through storage', () => {
		const store = new MemeSlotsStore();
		const saved = store.save(
			slot({
				caption: 'caption A',
				overlays: [{ id: 'o1', text: 'top', x: 0.5, y: 0.08, size: 0.08, bar: true, caps: true }]
			})
		);
		const reopened = new MemeSlotsStore();
		expect(reopened.list).toHaveLength(1);
		expect(reopened.list[0]?.caption).toBe('caption A');
		expect(reopened.list[0]?.overlays[0]?.text).toBe('top');
		expect(reopened.list[0]?.id).toBe(saved.id);
	});

	it('round-trips every caption style and layer field (slot whitelist)', () => {
		const store = new MemeSlotsStore();
		store.save(
			slot({
				altText: 'A cat asleep on a keyboard.',
				overlays: [
					{
						id: 'o1',
						text: 'full',
						x: 0.4,
						y: 0.7,
						size: 0.12,
						color: '#fde047',
						font: 'serif',
						caps: false,
						stroke: false,
						strokeWidth: 0.15,
						strokeColor: '#000000',
						lineHeight: 1.4,
						bar: true,
						barOpacity: 0.7,
						barColor: '#ffffff',
						barFull: true,
						align: 'right',
						rotation: -12,
						flipH: true,
						flipV: true,
						fx: 'pop',
						karaoke: true,
						karaokeColor: '#22d3ee',
						startMs: 100,
						endMs: 1500
					}
				],
				imageLayers: [
					{
						id: 'l1',
						src: 'https://cdn.example.com/sticker.png',
						aspect: 1.5,
						x: 0.3,
						y: 0.4,
						size: 0.2,
						rotate: 30,
						flipH: true,
						flipV: true,
						opacity: 0.5,
						lookId: 'noir'
					}
				]
			})
		);
		const back = new MemeSlotsStore().list[0]!;
		expect(back.altText).toBe('A cat asleep on a keyboard.');
		const o = back.overlays[0]!;
		expect(o.size).toBeCloseTo(0.12, 2);
		expect(o.color).toBe('#fde047');
		expect(o.font).toBe('serif');
		expect(o.caps).toBe(false);
		expect(o.stroke).toBe(false);
		expect(o.strokeWidth).toBeCloseTo(0.15, 2);
		expect(o.strokeColor).toBe('#000000');
		expect(o.lineHeight).toBeCloseTo(1.4, 2);
		expect(o.bar).toBe(true);
		expect(o.barOpacity).toBeCloseTo(0.7, 2);
		expect(o.barColor).toBe('#ffffff');
		expect(o.barFull).toBe(true);
		expect(o.align).toBe('right');
		expect(o.rotation).toBe(-12);
		expect(o.flipH).toBe(true);
		expect(o.flipV).toBe(true);
		expect(o.fx).toBe('pop');
		expect(o.karaoke).toBe(true);
		expect(o.karaokeColor).toBe('#22d3ee');
		expect(o.startMs).toBe(100);
		expect(o.endMs).toBe(1500);
		const l = back.imageLayers[0]!;
		expect(l.rotate).toBe(30);
		expect(l.flipH).toBe(true);
		expect(l.flipV).toBe(true);
		expect(l.opacity).toBeCloseTo(0.5, 2);
		expect(l.lookId).toBe('noir');
	});

	it('round-trips editable drawing layers', () => {
		const store = new MemeSlotsStore();
		store.save(
			slot({
				drawingGroups: [
					{
						id: 'drawing-1',
						label: 'Arrow',
						playback: 'replay',
						startMs: 300,
						visibleFromMs: 300,
						strokes: [
							{
								id: 'stroke-1',
								tool: 'arrow',
								color: '#ffffff',
								width: 0.012,
								opacity: 1,
								points: [
									{ x: 0.1, y: 0.2, atMs: 0 },
									{ x: 0.8, y: 0.7, atMs: 400 }
								]
							}
						]
					}
				]
			})
		);
		const restored = new MemeSlotsStore().list[0];
		expect(restored?.drawingGroups[0]?.playback).toBe('replay');
		expect(restored?.drawingGroups[0]?.strokes[0]?.points).toHaveLength(2);
	});

	it('round-trips effect tracks and the expert clip sequence', () => {
		const store = new MemeSlotsStore();
		store.save(
			slot({
				zoomWindows: [{ startMs: 500, endMs: 1500, factor: 2, cx: 0.5, cy: 0.5 }],
				fxWindows: [{ fx: 'flash', startMs: 0, endMs: 600, intensity: 0.8 }],
				speedWindows: [{ startMs: 1000, endMs: 2000, rate: 2 }],
				clips: [
					{ id: 'c1', startSec: 2, endSec: 6 },
					{ id: 'c2', startSec: 0, endSec: 2 }
				],
				expertTimeline: true
			})
		);
		// A relaunch parses storage — the tracks used to be dropped here, which
		// flattened every saved project back to a plain trim window.
		const restored = new MemeSlotsStore().list[0];
		expect(restored?.zoomWindows?.[0]?.factor).toBe(2);
		expect(restored?.fxWindows?.[0]?.fx).toBe('flash');
		expect(restored?.speedWindows?.[0]?.rate).toBe(2);
		expect(restored?.expertTimeline).toBe(true);
		expect(restored?.clips?.map((clip) => [clip.id, clip.startSec, clip.endSec])).toEqual([
			['c1', 2, 6],
			['c2', 0, 2]
		]);
	});

	it('drops malformed clip rows but keeps the rest', () => {
		const store = new MemeSlotsStore();
		store.save(
			slot({
				clips: [
					{ id: 'ok', startSec: 1, endSec: 3 },
					{ startSec: 5, endSec: 5 },
					null,
					{ startSec: 'x' }
				]
			})
		);
		const restored = new MemeSlotsStore().list[0];
		expect(restored?.clips).toHaveLength(1);
		expect(restored?.expertTimeline).toBe(true);
	});

	it('rejects foreign schema and malformed rows', () => {
		memory.set(MEME_SLOTS_KEY, '{not json');
		expect(new MemeSlotsStore().list).toHaveLength(0);
		memory.set(MEME_SLOTS_KEY, JSON.stringify({ schema: 'other.app', version: 1, list: [slot()] }));
		expect(new MemeSlotsStore().list).toHaveLength(0);
		// Empty-work slot rows are dropped.
		memory.set(
			MEME_SLOTS_KEY,
			JSON.stringify({
				schema: 'bitos.meme.slots',
				version: 1,
				list: [slot({ caption: '', media: null }), slot({ caption: 'keep' })]
			})
		);
		const store = new MemeSlotsStore();
		expect(store.list).toHaveLength(1);
		expect(store.list[0]?.caption).toBe('keep');
	});

	it('caps stored slots at the budget, freshest first', () => {
		const store = new MemeSlotsStore();
		for (let i = 0; i < MAX_MEME_SLOTS + 3; i++) {
			store.save(slot({ caption: `slot ${i}` }));
		}
		expect(store.list).toHaveLength(MAX_MEME_SLOTS);
		expect(store.list[0]?.caption).toBe(`slot ${MAX_MEME_SLOTS + 2}`);
		const reopened = new MemeSlotsStore();
		expect(reopened.list).toHaveLength(MAX_MEME_SLOTS);
	});

	it('overwrites by id instead of appending', () => {
		const store = new MemeSlotsStore();
		const saved = store.save(slot({ caption: 'first' }));
		store.save({ ...slot({ caption: 'second' }), id: saved.id });
		expect(store.list).toHaveLength(1);
		expect(store.list[0]?.caption).toBe('second');
	});

	it('duplicates a saved project with an independent id and label', () => {
		const store = new MemeSlotsStore();
		const saved = store.save(slot({ label: 'Launch', caption: 'original' }));
		const copy = store.duplicate(saved.id);
		expect(copy?.id).not.toBe(saved.id);
		expect(copy?.label).toBe('Copy of Launch');
		expect(copy?.caption).toBe('original');
		expect(store.list).toHaveLength(2);
	});

	it('renames a save point and persists the label', () => {
		const store = new MemeSlotsStore();
		const saved = store.save(slot({ label: 'First' }));
		expect(store.rename(saved.id, '  Final cut  ')?.label).toBe('Final cut');
		expect(new MemeSlotsStore().list[0]?.label).toBe('Final cut');
	});

	it('removes slots and persists removals', () => {
		const store = new MemeSlotsStore();
		const saved = store.save(slot());
		new MemeSlotsStore();
		store.remove(saved.id);
		expect(new MemeSlotsStore().list).toHaveLength(0);
	});

	it('normalizes cues/layers and clamps rate + trim on parse', () => {
		const store = new MemeSlotsStore();
		store.save(
			slot({
				sfxCues: [
					{ id: 'c1', sfx: 'boom', atMs: -50, gain: 5 },
					{ id: 'c2', sfx: 'custom', atMs: 100, gain: 1 }
				],
				playbackRate: 9,
				trimStartSec: -3,
				trimEndSec: Number.NaN
			})
		);
		const reopened = new MemeSlotsStore();
		const parsed = reopened.list[0];
		// Negative time coerces to 0, custom-without-soundId drops, gain clamps.
		expect(parsed?.sfxCues).toHaveLength(1);
		expect(parsed?.sfxCues[0]?.atMs).toBe(0);
		expect(parsed?.sfxCues[0]?.gain).toBe(1);
		expect(parsed?.playbackRate).toBe(2);
		expect(parsed?.trimStartSec).toBe(0);
		expect(parsed?.trimEndSec).toBeNull();
	});
});
