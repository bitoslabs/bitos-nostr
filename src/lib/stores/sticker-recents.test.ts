import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: false }));

import { parseStickerRecents, type RecentSticker } from './sticker-recents.svelte';
import { MAX_RECENT_STICKERS } from '$lib/meme/stickers';

const glyph = (value: string): RecentSticker => ({ kind: 'glyph', value });
const image = (url: string): RecentSticker => ({ kind: 'image', url, name: 'sticker' });

describe('parseStickerRecents', () => {
	it('returns an empty list for missing or corrupt storage', () => {
		expect(parseStickerRecents(null)).toEqual([]);
		expect(parseStickerRecents('{oops')).toEqual([]);
		expect(parseStickerRecents('{"kind":"glyph"}')).toEqual([]);
	});

	it('keeps glyphs and image URLs, dropping junk rows', () => {
		const parsed = parseStickerRecents(
			JSON.stringify([
				glyph('🚀'),
				image('https://example.com/a.gif'),
				image('javascript:alert(1)'),
				{ kind: 'image', url: 'https://example.com/b.png' },
				{ kind: 'glyph', value: 42 },
				'row'
			])
		);
		expect(parsed).toEqual([glyph('🚀'), image('https://example.com/a.gif')]);
	});

	it('dedupes repeated picks and caps the list', () => {
		const rows = Array.from({ length: MAX_RECENT_STICKERS + 5 }, (_, i) => glyph(`g${i}`));
		rows.push(glyph('g0'));
		const parsed = parseStickerRecents(JSON.stringify(rows));
		expect(parsed).toHaveLength(MAX_RECENT_STICKERS);
		expect(parsed[0]).toEqual(glyph('g0'));
	});
});
