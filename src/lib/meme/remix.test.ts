import { describe, expect, it } from 'vitest';
import {
	applyRemixPayload,
	canRemix,
	decodeRemixPayload,
	encodeRemixPayload,
	isRemixLicense,
	remixChainOf,
	remixLayoutOf,
	remixOf,
	remixSourceKey,
	remixTagsFor,
	rightsOf,
	rightsTagsFor,
	wouldCycle
} from './remix';
import { makeClassicPair, makeOverlay, normalizeSfxCue } from './schema';

const SOURCE = { eventId: 'ab'.repeat(32), pubkey: 'cd'.repeat(32), relays: ['wss://relay.one'] };

describe('encode/decode payload', () => {
	it('round-trips overlays + cues through the compact wire form', () => {
		const overlays = [
			makeOverlay({ text: 'WHEN THE CODE', y: 0.12, color: '#fde047', bar: true }),
			makeOverlay({ text: 'SHIPS ON FRIDAY', y: 0.86, caps: false })
		];
		const sfxCues = [
			normalizeSfxCue({ sfx: 'boom', atMs: 1500, gain: 0.8 })!,
			normalizeSfxCue({ sfx: 'custom', soundId: 'snd-1', atMs: 900, gain: 1 })!
		];
		const encoded = encodeRemixPayload({ overlays, sfxCues });
		expect(encoded.length).toBeLessThan(700);
		const back = decodeRemixPayload(encoded)!;
		expect(back.overlays.map((o) => o.text)).toEqual(['WHEN THE CODE', 'SHIPS ON FRIDAY']);
		expect(back.overlays[0]!.color).toBe('#fde047');
		expect(back.overlays[0]!.bar).toBe(true);
		expect(back.overlays[1]!.caps).toBe(false);
		// cues keep their time + gain
		const boom = back.sfxCues.find((c) => c.sfx === 'boom')!;
		expect(boom.atMs).toBe(1500);
		expect(boom.gain).toBe(0.8);
		const custom = back.sfxCues.find((c) => c.sfx === 'custom')!;
		expect(custom.soundId).toBe('snd-1');
	});

	it('carries the cue in/out trim on the wire', () => {
		const cues = [
			normalizeSfxCue({
				sfx: 'boom',
				atMs: 500,
				gain: 1,
				offsetMs: 300,
				durationMs: 900
			})!
		];
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [], sfxCues: cues }))!;
		const cue = back.sfxCues[0]!;
		expect(cue.offsetMs).toBe(300);
		expect(cue.durationMs).toBe(900);
	});

	it('round-trips a color look (wire `l`) and omits it when none', () => {
		const overlay = makeOverlay({ text: 'gm' });
		// noir rides; unknown ids degrade to absent (not a crash, not garbage)
		const withLook = decodeRemixPayload(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'noir' })
		)!;
		expect(withLook.lookId).toBe('noir');
		const unknownLook = decodeRemixPayload(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'bogus' as never })
		)!;
		expect(unknownLook.lookId).toBeUndefined();
		const noLook = JSON.parse(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'none' })
		) as Record<string, unknown>;
		expect(noLook).not.toHaveProperty('l');
	});

	it('carries a scaled look as `li` and leaves full strength implicit', () => {
		const overlay = makeOverlay({ text: 'gm' });
		const scaled = JSON.parse(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'noir', lookIntensity: 0.4 })
		) as Record<string, unknown>;
		expect(scaled.li).toBe(40);
		const back = decodeRemixPayload(JSON.stringify(scaled))!;
		expect(back.lookId).toBe('noir');
		expect(back.lookIntensity).toBeCloseTo(0.4, 6);

		// Full strength costs no wire budget — `l` alone means 100%.
		const full = JSON.parse(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'noir', lookIntensity: 1 })
		) as Record<string, unknown>;
		expect(full).not.toHaveProperty('li');
		expect(decodeRemixPayload(JSON.stringify(full))!.lookIntensity).toBe(1);

		// Junk degrades to full strength instead of a crash.
		const junk = JSON.parse(
			encodeRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'noir' })
		) as Record<string, unknown>;
		junk.li = 'nope';
		expect(decodeRemixPayload(JSON.stringify(junk))!.lookIntensity).toBe(1);
	});

	it('carries manual colour correction as `ad` and omits it at neutral', () => {
		const overlay = makeOverlay({ text: 'gm' });
		const tuned = JSON.parse(
			encodeRemixPayload({
				overlays: [overlay],
				sfxCues: [],
				adjust: { brightness: 1.2, contrast: 0.9, saturation: 1.5 }
			})
		) as Record<string, unknown>;
		expect(tuned.ad).toEqual([120, 90, 150]);
		const back = decodeRemixPayload(JSON.stringify(tuned))!;
		expect(back.adjust).toEqual({ brightness: 1.2, contrast: 0.9, saturation: 1.5 });

		const neutral = JSON.parse(
			encodeRemixPayload({
				overlays: [overlay],
				sfxCues: [],
				adjust: { brightness: 1, contrast: 1, saturation: 1 }
			})
		) as Record<string, unknown>;
		expect(neutral).not.toHaveProperty('ad');
		expect(decodeRemixPayload(JSON.stringify(neutral))!.adjust).toBeUndefined();

		// A malformed triple is ignored entirely (neutral ⇒ omitted).
		const junk = JSON.parse(encodeRemixPayload({ overlays: [overlay], sfxCues: [] })) as Record<
			string,
			unknown
		>;
		junk.ad = ['x', null, 3];
		expect(decodeRemixPayload(JSON.stringify(junk))!.adjust).toBeUndefined();
	});

	it('round-trips timed overlay windows', () => {
		const overlay = makeOverlay({ text: 'LATE PUNCHLINE' });
		overlay.startMs = 1200;
		overlay.endMs = 3400;
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [overlay], sfxCues: [] }))!;
		expect(back.overlays[0]!.startMs).toBe(1200);
		expect(back.overlays[0]!.endMs).toBe(3400);
	});

	it('packs defaults off the wire (smallest possible payload)', () => {
		const overlay = makeOverlay({ text: 'gm' });
		const encoded = encodeRemixPayload({ overlays: [overlay], sfxCues: [] });
		const raw = JSON.parse(encoded) as { o: Record<string, unknown>[] };
		// defaults (caps/stroke true, bar false, impact, white) are omitted
		expect(raw.o[0]).not.toHaveProperty('k');
		expect(raw.o[0]).not.toHaveProperty('o');
		expect(raw.o[0]).not.toHaveProperty('b');
		expect(raw.o[0]).not.toHaveProperty('f');
		expect(raw.o[0]).not.toHaveProperty('c');
	});

	it('rejects malformed payloads', () => {
		expect(decodeRemixPayload(undefined)).toBeNull();
		expect(decodeRemixPayload('not json')).toBeNull();
		expect(decodeRemixPayload('{}')).toBeNull();
		expect(decodeRemixPayload(JSON.stringify({ v: 1, o: 'nope' }))).toBeNull();
	});
});

describe('remix tags', () => {
	it('builds remix + meme + attribution p tags', () => {
		const tags = remixTagsFor(SOURCE, { overlays: makeClassicPair(), sfxCues: [] });
		expect(tags[0]).toEqual(['remix', SOURCE.eventId, 'wss://relay.one']);
		expect(tags[1]![0]).toBe('meme');
		expect(tags[2]).toEqual(['p', SOURCE.pubkey]);
		// lineages read back identically
		expect(remixOf(tags)).toEqual(SOURCE);
		expect(remixLayoutOf(tags)?.overlays).toHaveLength(2);
	});

	it('caps relay hints at three', () => {
		const tags = remixTagsFor(
			{ ...SOURCE, relays: ['wss://a', 'wss://b', 'wss://c', 'wss://d'] },
			{ overlays: [], sfxCues: [] }
		);
		expect(tags[0]).toHaveLength(5); // ['remix', id, a, b, c]
	});

	it('returns null lineage for events without a remix tag', () => {
		expect(remixOf([['t', 'bitz']])).toBeNull();
		expect(remixLayoutOf([['t', 'bitz']])).toBeNull();
	});
});

describe('applyRemixPayload', () => {
	it('carries the look through the clone (fresh ids, same brand)', () => {
		const overlay = makeOverlay({ text: 'gm' });
		const applied = applyRemixPayload({ overlays: [overlay], sfxCues: [], lookId: 'vhs' });
		expect(applied.lookId).toBe('vhs');
		expect(applied.overlays[0]!.id).not.toBe(overlay.id);
	});
	it('clones with fresh ids and normalized rows', () => {
		const original = makeClassicPair();
		const payload = {
			overlays: original,
			sfxCues: [normalizeSfxCue({ sfx: 'ding', atMs: 5, gain: 1 })!]
		};
		const applied = applyRemixPayload(payload);
		expect(applied.overlays.map((o) => o.text)).toEqual(original.map((o) => o.text));
		expect(applied.overlays.map((o) => o.id)).not.toEqual(original.map((o) => o.id));
		expect(applied.sfxCues).toHaveLength(1);
		expect(applied.sfxCues[0]!.id).not.toBe(payload.sfxCues[0]!.id);
	});

	it('drops malformed rows instead of failing', () => {
		const applied = applyRemixPayload({
			overlays: [makeOverlay({ text: 'ok' }), makeOverlay({ text: '' })],
			sfxCues: []
		});
		// empty-text overlay is dropped by normalizeOverlay; the wire decode
		// already drops them, and apply keeps the guarantee for direct clones
		expect(applied.overlays.map((o) => o.text)).toEqual(['ok']);
	});
});

describe('remixSourceKey', () => {
	it('keys a regular event by its id', () => {
		const key = remixSourceKey({
			id: 'ab'.repeat(32),
			pubkey: 'cd'.repeat(32),
			kind: 22,
			tags: [['t', 'bitz']]
		});
		expect(key).toBe(`event:${'ab'.repeat(32)}`);
	});

	it('keys an addressable event by coordinate', () => {
		const key = remixSourceKey({
			id: 'ab'.repeat(32),
			pubkey: 'cd'.repeat(32),
			kind: 34236,
			tags: [['d', 'viral-edit']]
		});
		expect(key).toBe(`addr:34236:${'cd'.repeat(32)}:viral-edit`);
	});
});

describe('remix chain (DAG projection)', () => {
	const id = (n: number) => n.toString(16).padStart(64, '0');
	const tags = (source: { eventId: string; pubkey: string }) => [
		['remix', source.eventId, 'wss://relay.one'],
		['p', source.pubkey]
	];

	it('walks a three-hop chain with depths 0,1,2', async () => {
		const load = async (eventId: string) => {
			if (eventId === id(0)) return tags({ eventId: id(1), pubkey: 'ff'.repeat(32) });
			if (eventId === id(1)) return tags({ eventId: id(2), pubkey: 'ee'.repeat(32) });
			return null;
		};
		const result = await remixChainOf(tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }), load);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.chain.map((a) => a.depth)).toEqual([0, 1, 2]);
		expect(result.chain.map((a) => a.eventId)).toEqual([id(0), id(1), id(2)]);
		expect(result.truncated).toBe(false);
	});

	it('ends the chain when an ancestor is unknown to the loader', async () => {
		const result = await remixChainOf(
			tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }),
			async () => null
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.chain).toHaveLength(1);
		expect(result.truncated).toBe(false);
	});

	it('reports a cycle when an ancestor repeats', async () => {
		const load = async () => tags({ eventId: id(0), pubkey: 'ab'.repeat(32) });
		const result = await remixChainOf(tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }), load);
		expect(result).toEqual({ ok: false, reason: 'cycle' });
	});

	it('truncates beyond MAX_REMIX_DEPTH without treating depth as a cycle', async () => {
		const load = async (eventId: string) => {
			const n = Number.parseInt(eventId.slice(-8), 16);
			return tags({ eventId: id(n + 1), pubkey: 'ab'.repeat(32) });
		};
		const result = await remixChainOf(tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }), load);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.chain).toHaveLength(32);
		expect(result.truncated).toBe(true);
	});

	it('maps a loader throw to loader-error', async () => {
		const result = await remixChainOf(
			tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }),
			async () => {
				throw new Error('relay down');
			}
		);
		expect(result).toEqual({ ok: false, reason: 'loader-error' });
	});

	it('forwards each hop’s publisher relay hints to the loader', async () => {
		const seen: Array<string[]> = [];
		const result = await remixChainOf(
			tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }),
			async (eventId, hints) => {
				seen.push(hints ?? []);
				// Hint goes to hop 1; hop 1 is a dead end.
				return eventId === id(0)
					? [
							['remix', id(1), 'wss://relay.two'],
							['p', 'ff'.repeat(32)]
						]
					: null;
			}
		);
		expect(result.ok).toBe(true);
		// The walk relayed the caller's hint (relay.one) for the first hop and
		// the ancestor's own stamped hint (relay.two) for the second.
		expect(seen).toEqual([['wss://relay.one'], ['wss://relay.two']]);
	});

	it('still walks when the loader ignores the hints (arity-1 loaders)', async () => {
		const load = async (eventId: string) => {
			if (eventId === id(0)) return tags({ eventId: id(1), pubkey: 'ff'.repeat(32) });
			return null;
		};
		const result = await remixChainOf(tags({ eventId: id(0), pubkey: 'ab'.repeat(32) }), load);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.chain).toHaveLength(2);
	});
});

describe('wouldCycle (publish guard)', () => {
	const id = (n: number) => n.toString(16).padStart(64, '0');
	const tags = (source: { eventId: string; pubkey: string }) => [
		['remix', source.eventId, 'wss://relay.one'],
		['p', source.pubkey]
	];

	it('allows a fresh chain that never repeats', async () => {
		const load = async (eventId: string) =>
			eventId === id(1) ? tags({ eventId: id(2), pubkey: 'ee'.repeat(32) }) : null;
		expect(await wouldCycle(id(9), { eventId: id(1), pubkey: 'ee'.repeat(32) }, load)).toBe(false);
	});

	it('rejects self-reference outright', async () => {
		expect(
			await wouldCycle(id(1), { eventId: id(1), pubkey: 'ee'.repeat(32) }, async () => null)
		).toBe(true);
	});

	it('rejects when the new id already sits in the ancestry', async () => {
		const load = async (eventId: string) =>
			eventId === id(1) ? tags({ eventId: id(2), pubkey: 'ee'.repeat(32) }) : null;
		expect(await wouldCycle(id(2), { eventId: id(1), pubkey: 'ee'.repeat(32) }, load)).toBe(true);
	});

	it('rejects on loader failure (unknown history must not loop)', async () => {
		expect(
			await wouldCycle(id(9), { eventId: id(1), pubkey: 'ee'.repeat(32) }, async () => {
				throw new Error('offline');
			})
		).toBe(true);
	});
});

/* ------------------------------ remix rights (S-013) ----------------------------- */

describe('rightsTagsFor / rightsOf round-trip', () => {
	it('emits license + attribution and reads them back', () => {
		const tags = rightsTagsFor('CC-BY-4.0', 'clip by @dev dean');
		const rights = rightsOf(tags);
		expect(rights.license).toBe('CC-BY-4.0');
		expect(rights.known).toBe(true);
		expect(rights.remixable).toBe(true);
		expect(rights.attribution).toBe('clip by @dev dean');
	});

	it('omits the attribution tag when no credit is given', () => {
		const tags = rightsTagsFor('CC0-1.0');
		expect(tags).toHaveLength(1);
		expect(rightsOf(tags).attribution).toBe('');
	});

	it('caps attribution text at 140 chars', () => {
		const tags = rightsTagsFor('CC-BY-4.0', 'x'.repeat(300));
		expect(rightsOf(tags).attribution).toHaveLength(140);
	});

	it('does not type-check arbitrary codes', () => {
		// unknown codes still readable (tolerant), but not emittable
		expect(isRemixLicense('WTFPL')).toBe(false);
		expect(rightsOf([['license', 'WTFPL']])).toMatchObject({ known: false, remixable: true });
	});
});

describe('rightsOf advisory semantics (§17.3)', () => {
	it('missing rights tags default permissive — reels are never hidden/blocked', () => {
		const rights = rightsOf([['remix', 'a'.repeat(64)]]);
		expect(rights).toEqual({ license: '', known: false, remixable: true, attribution: '' });
	});

	it('bitz/all-reserved is known and not remixable', () => {
		const rights = rightsOf([['license', 'bitz/all-reserved']]);
		expect(rights.known).toBe(true);
		expect(rights.remixable).toBe(false);
	});

	it('bitz/source-permission is known and not auto-remixable', () => {
		const rights = rightsOf([['license', 'bitz/source-permission']]);
		expect(rights.known).toBe(true);
		expect(rights.remixable).toBe(false);
	});
});

describe('canRemix policy matrix', () => {
	it('permissive licenses offer remix with no prompt', () => {
		expect(canRemix(rightsOf([['license', 'CC0-1.0']]))).toEqual({
			allowed: true,
			requiresAsk: false
		});
	});

	it('restrictive licenses still ALLOW remix but require asking the creator', () => {
		const { allowed, requiresAsk } = canRemix(rightsOf([['license', 'bitz/all-reserved']]));
		// Advisory network: the feature is never removed, only gated behind a prompt.
		expect(allowed).toBe(true);
		expect(requiresAsk).toBe(true);
	});

	it('unknown licenses default to no prompt', () => {
		expect(canRemix(rightsOf([])).requiresAsk).toBe(false);
	});
});

describe('remixOf reads the bitz:edge variant (§17.3 grammar)', () => {
	it('parses ["bitz:edge","remix","event:<id>","1"] with p-tag attribution', () => {
		const src = remixOf([
			['bitz:edge', 'remix', `event:${'a'.repeat(64)}`, '1'],
			['p', 'ee'.repeat(32)]
		]);
		expect(src?.eventId).toBe('a'.repeat(64));
		expect(src?.pubkey).toBe('ee'.repeat(32));
		expect(src?.relays).toEqual([]);
	});

	it('keeps reading the legacy plain `remix` tag', () => {
		const src = remixOf([['remix', 'b'.repeat(64), 'wss://r.example']]);
		expect(src?.eventId).toBe('b'.repeat(64));
		expect(src?.relays).toEqual(['wss://r.example']);
	});
});

describe('karaoke on the wire', () => {
	it('carries the flag + highlight only with a window', () => {
		const karaoke = makeOverlay({
			text: 'one two three',
			karaoke: true,
			karaokeColor: '#22d3ee',
			startMs: 0,
			endMs: 1500
		});
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [karaoke], sfxCues: [] }))!;
		expect(back.overlays[0]!.karaoke).toBe(true);
		expect(back.overlays[0]!.karaokeColor).toBe('#22d3ee');

		// The default highlight costs no wire space and still round-trips true.
		const plain = makeOverlay({ text: 'one two', karaoke: true, startMs: 0, endMs: 800 });
		const encoded = encodeRemixPayload({ overlays: [plain], sfxCues: [] });
		expect(encoded).not.toContain('"h"');
		const decoded = decodeRemixPayload(encoded)!;
		expect(decoded.overlays[0]!.karaoke).toBe(true);
		expect(decoded.overlays[0]!.karaokeColor).toBe('#ffe14d');
	});

	it('drops karaoke from an untimed caption instead of shipping a dead flag', () => {
		const untimed = makeOverlay({ text: 'no window', karaoke: true });
		const encoded = encodeRemixPayload({ overlays: [untimed], sfxCues: [] });
		expect(encoded).not.toContain('"q"');
		expect(decodeRemixPayload(encoded)!.overlays[0]!.karaoke).toBe(false);
	});
});

describe('typography on the wire', () => {
	it('carries outline width, bar opacity and alignment', () => {
		const overlay = makeOverlay({
			text: 'left aligned',
			strokeWidth: 0.15,
			bar: true,
			barOpacity: 0.8,
			align: 'left'
		});
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [overlay], sfxCues: [] }))!;
		// Before this, a remix came back with the default lockup and centred text.
		expect(back.overlays[0]!.strokeWidth).toBeCloseTo(0.15, 2);
		expect(back.overlays[0]!.barOpacity).toBeCloseTo(0.8, 2);
		expect(back.overlays[0]!.align).toBe('left');
	});

	it('carries line spacing, omitted at the default', () => {
		const loose = makeOverlay({ text: 'two lines', lineHeight: 1.5 });
		const encoded = encodeRemixPayload({ overlays: [loose], sfxCues: [] });
		expect(encoded).toContain('"lh":150');
		expect(decodeRemixPayload(encoded)!.overlays[0]!.lineHeight).toBe(1.5);
		const tight = encodeRemixPayload({ overlays: [makeOverlay({ text: 'default' })], sfxCues: [] });
		expect(tight).not.toContain('"lh"');
	});

	it('carries the caption entrance motion, omitted at none', () => {
		const spin = makeOverlay({ text: 'pop', fx: 'spin' });
		const encoded = encodeRemixPayload({ overlays: [spin], sfxCues: [] });
		expect(encoded).toContain('"fx":"spin"');
		expect(decodeRemixPayload(encoded)!.overlays[0]!.fx).toBe('spin');
		const plain = encodeRemixPayload({ overlays: [makeOverlay({ text: 'still' })], sfxCues: [] });
		expect(plain).not.toContain('"fx"');
		expect(decodeRemixPayload(plain)!.overlays[0]!.fx).toBe('none');
	});

	it('ignores unknown motion ids from a foreign payload', () => {
		const encoded = encodeRemixPayload({ overlays: [makeOverlay({ text: 'x' })], sfxCues: [] });
		const tampered = encoded.replace('"o":[{', '"o":[{"fx":"explode",');
		const back = decodeRemixPayload(tampered)!;
		expect(back.overlays[0]!.fx).toBe('none');
	});

	it('carries the full-width bar flag, omitted when hugging', () => {
		const wide = makeOverlay({ text: 'subtitle', bar: true, barFull: true });
		const encoded = encodeRemixPayload({ overlays: [wide], sfxCues: [] });
		expect(encoded).toContain('"bf":true');
		expect(decodeRemixPayload(encoded)!.overlays[0]!.barFull).toBe(true);
		const hugged = encodeRemixPayload({
			overlays: [makeOverlay({ text: 'hug', bar: true })],
			sfxCues: []
		});
		expect(hugged).not.toContain('"bf"');
	});

	it('carries explicit outline/bar colours, omitted at auto', () => {
		const tinted = makeOverlay({
			text: 'edge',
			stroke: true,
			strokeColor: '#fde047',
			bar: true,
			barColor: '#000000'
		});
		const encoded = encodeRemixPayload({ overlays: [tinted], sfxCues: [] });
		expect(encoded).toContain('"sc":"#fde047"');
		expect(encoded).toContain('"bc":"#000000"');
		const back = decodeRemixPayload(encoded)!.overlays[0]!;
		expect(back.strokeColor).toBe('#fde047');
		expect(back.barColor).toBe('#000000');
		const auto = encodeRemixPayload({ overlays: [makeOverlay({ text: 'auto' })], sfxCues: [] });
		expect(auto).not.toContain('"sc"');
		expect(auto).not.toContain('"bc"');
	});

	it('carries mirror flags, omitted when unmirrored', () => {
		const mirrored = makeOverlay({ text: 'backwards', flipH: true });
		const encoded = encodeRemixPayload({ overlays: [mirrored], sfxCues: [] });
		expect(encoded).toContain('"fh":true');
		expect(encoded).not.toContain('"fv"');
		const back = decodeRemixPayload(encoded)!.overlays[0]!;
		expect(back.flipH).toBe(true);
		expect(back.flipV).toBe(false);
		const plain = encodeRemixPayload({ overlays: [makeOverlay({ text: 'normal' })], sfxCues: [] });
		expect(plain).not.toContain('"fh"');
		expect(plain).not.toContain('"fv"');
	});

	it('carries caption rotation, omitted at upright', () => {
		const tilted = makeOverlay({ text: 'tilted', rotation: -12 });
		const encoded = encodeRemixPayload({ overlays: [tilted], sfxCues: [] });
		expect(encoded).toContain('"ro":-12');
		expect(decodeRemixPayload(encoded)!.overlays[0]!.rotation).toBe(-12);
		const upright = encodeRemixPayload({
			overlays: [makeOverlay({ text: 'upright' })],
			sfxCues: []
		});
		expect(upright).not.toContain('"ro"');
	});

	it('right alignment rides too', () => {
		const overlay = makeOverlay({ text: 'right', align: 'right' });
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [overlay], sfxCues: [] }))!;
		expect(back.overlays[0]!.align).toBe('right');
	});

	it('omits everything at the defaults, so old payloads stay byte-identical', () => {
		const plain = makeOverlay({ text: 'plain', bar: true });
		const encoded = encodeRemixPayload({ overlays: [plain], sfxCues: [] });
		for (const key of ['"so"', '"bo"', '"al"']) expect(encoded).not.toContain(key);
		const back = decodeRemixPayload(encoded)!;
		expect(back.overlays[0]!.align).toBe('center');
		expect(back.overlays[0]!.strokeWidth).toBeCloseTo(0.08, 2);
		expect(back.overlays[0]!.barOpacity).toBeCloseTo(0.55, 2);
	});

	it('clamps junk from a hostile payload and ignores an unknown alignment', () => {
		const encoded = JSON.stringify({
			v: 1,
			o: [{ t: 'x', x: 0.5, y: 0.5, s: 0.1, so: 999, bo: 400, al: 'z' }],
			c: []
		});
		const back = decodeRemixPayload(encoded)!;
		expect(back.overlays[0]!.strokeWidth).toBeCloseTo(0.2, 2);
		expect(back.overlays[0]!.barOpacity).toBe(1);
		expect(back.overlays[0]!.align).toBe('center');
	});
});

describe('wire budget with every field set', () => {
	it('a fully-loaded pair still fits the 700-char tag', () => {
		// Every optional key rides at once (colour, font, caps off, thick outline,
		// bar at 85%, right align, karaoke with a custom highlight, window) — the
		// worst case the tag has to survive, so growing the wire can't silently
		// push a real meme past the limit.
		const heavy = (text: string, y: number) =>
			makeOverlay({
				text,
				y,
				size: 0.12,
				color: '#fde047',
				font: 'mono',
				caps: false,
				strokeWidth: 0.18,
				bar: true,
				barOpacity: 0.85,
				align: 'right',
				karaoke: true,
				karaokeColor: '#22d3ee',
				startMs: 0,
				endMs: 1800
			});
		const encoded = encodeRemixPayload({
			overlays: [heavy('when the mempool finally clears', 0.12), heavy('and the fees drop', 0.86)],
			sfxCues: []
		});
		expect(encoded.length).toBeLessThan(700);
	});
});

describe('caption style contract on the wire', () => {
	it('round-trips every style field in one payload', () => {
		const overlay = makeOverlay({
			text: 'every field',
			size: 0.14,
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
			align: 'left',
			fx: 'pop',
			karaoke: true,
			karaokeColor: '#22d3ee',
			startMs: 0,
			endMs: 1200
		});
		const back = decodeRemixPayload(encodeRemixPayload({ overlays: [overlay], sfxCues: [] }))!
			.overlays[0]!;
		expect(back.size).toBeCloseTo(0.14, 2);
		expect(back.color).toBe('#fde047');
		expect(back.font).toBe('serif');
		expect(back.caps).toBe(false);
		expect(back.stroke).toBe(false);
		expect(back.strokeWidth).toBeCloseTo(0.15, 2);
		expect(back.strokeColor).toBe('#000000');
		expect(back.lineHeight).toBeCloseTo(1.4, 2);
		expect(back.bar).toBe(true);
		expect(back.barOpacity).toBeCloseTo(0.7, 2);
		expect(back.barColor).toBe('#ffffff');
		expect(back.barFull).toBe(true);
		expect(back.align).toBe('left');
		expect(back.fx).toBe('pop');
		expect(back.karaoke).toBe(true);
		expect(back.karaokeColor).toBe('#22d3ee');
		expect(back.startMs).toBe(0);
		expect(back.endMs).toBe(1200);
	});
});
