/**
 * Recently used stickers (per device).
 *
 * The sticker hub draws from five sources (curated glyphs, Nostr packs, GIFs,
 * icons, your own pack); without recents every pick starts from scrolling.
 * Entries are either a glyph (text sticker) or an image URL (custom/Nostr/GIF/
 * SVG sticker), deduped and capped.
 */
import { browser } from '$app/environment';
import { MAX_RECENT_STICKERS } from '$lib/meme/stickers';

export type RecentSticker =
	{ kind: 'glyph'; value: string } | { kind: 'image'; url: string; name: string };

export const STICKER_RECENTS_KEY = 'bitos:studio:sticker-recents';

const IMAGE_URL = /^(https?:\/\/|data:image\/|blob:)/i;

function isGlyph(entry: unknown): entry is { kind: 'glyph'; value: string } {
	return (
		typeof entry === 'object' &&
		entry !== null &&
		(entry as { kind?: unknown }).kind === 'glyph' &&
		typeof (entry as { value?: unknown }).value === 'string' &&
		(entry as { value: string }).value.length > 0 &&
		(entry as { value: string }).value.length <= 24
	);
}

function isImage(entry: unknown): entry is { kind: 'image'; url: string; name: string } {
	if (typeof entry !== 'object' || entry === null) return false;
	const candidate = entry as { kind?: unknown; url?: unknown; name?: unknown };
	return (
		candidate.kind === 'image' &&
		typeof candidate.url === 'string' &&
		IMAGE_URL.test(candidate.url) &&
		typeof candidate.name === 'string'
	);
}

function keyOf(entry: RecentSticker): string {
	return entry.kind === 'glyph' ? `glyph:${entry.value}` : `image:${entry.url}`;
}

/** Parse + sanitise persisted recents; unknown/corrupt rows are dropped. */
export function parseStickerRecents(raw: string | null): RecentSticker[] {
	if (!raw) return [];
	try {
		const data = JSON.parse(raw) as unknown;
		if (!Array.isArray(data)) return [];
		const seen: string[] = [];
		const out: RecentSticker[] = [];
		for (const row of data) {
			if (!isGlyph(row) && !isImage(row)) continue;
			const key = keyOf(row);
			if (seen.includes(key)) continue;
			seen.push(key);
			out.push(row);
			if (out.length >= MAX_RECENT_STICKERS) break;
		}
		return out;
	} catch {
		return [];
	}
}

class StickerRecentsStore {
	list = $state<RecentSticker[]>([]);

	constructor() {
		if (!browser) return;
		try {
			this.list = parseStickerRecents(localStorage.getItem(STICKER_RECENTS_KEY));
		} catch {
			/* storage blocked — keep the in-memory list */
		}
	}

	record(entry: RecentSticker): void {
		if (entry.kind === 'glyph' && !entry.value.trim()) return;
		if (entry.kind === 'image' && !IMAGE_URL.test(entry.url)) return;
		this.list = [entry, ...this.list.filter((item) => keyOf(item) !== keyOf(entry))].slice(
			0,
			MAX_RECENT_STICKERS
		);
		this.persist();
	}

	clear(): void {
		this.list = [];
		this.persist();
	}

	private persist(): void {
		if (!browser) return;
		try {
			localStorage.setItem(STICKER_RECENTS_KEY, JSON.stringify(this.list));
		} catch {
			/* full/blocked storage — recents stay session-only */
		}
	}
}

export const stickerRecents = new StickerRecentsStore();
