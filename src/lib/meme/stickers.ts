/**
 * Emoji sticker packs (user concept #3). A sticker is deliberately NOT a new
 * schema object: it rides `MemeTextOverlay` with a single-grapheme text, no
 * stroke, bigger size — so drafts, templates and the remix wire payload
 * (`meme` tag) carry stickers unchanged. Zero migration, zero custom kinds.
 */
import { makeOverlay, type MemeTextOverlay } from './schema';
import type { MemeFx } from './fx';

export interface StickerPack {
	id: string;
	label: string;
	/** Single-grapheme emoji (no ZWJ complexity rules — plain emoji only). */
	stickers: string[];
}

/** Curated packs — punchy meme vocabulary, no licensing (system emoji). */
export const STICKER_PACKS: StickerPack[] = [
	{
		id: 'crypto',
		label: 'Crypto',
		stickers: ['₿', '🚀', '🌕', '⚡', '🟠', '📈', '💎', '🙌']
	},
	{
		id: 'reactions',
		label: 'Reactions',
		stickers: ['😂', '💀', '😈', '🤡', '👀', '🔥', '💯', '🫡']
	},
	{
		id: 'moods',
		label: 'Moods',
		stickers: ['😭', '🥲', '😤', '🤯', '😴', '🤔', '😳', '🥶']
	},
	{
		id: 'money',
		label: 'Money',
		stickers: ['💰', '🤑', '💸', '🪙', '📈', '📉', '🏦', '⚡']
	},
	{
		id: 'chaos',
		label: 'Chaos',
		stickers: ['💥', '🌪️', '🚨', '☠️', '🎮', '🏆', '🧠', '🍄']
	},
	{
		id: 'love',
		label: 'Love',
		stickers: ['❤️', '🧡', '💜', '🖤', '💌', '🫶', '😭', '✨']
	}
];

/** Distinct emoji across all packs (recents seed-order, deduped). */
export const ALL_STICKERS: string[] = [...new Set(STICKER_PACKS.flatMap((p) => p.stickers))];

/**
 * Search words per curated glyph (emoji have no names in the packs). Kept
 * deliberately small — one obvious English word per sticker is enough for the
 * studio's "search stickers" box.
 */
export const STICKER_KEYWORDS: Record<string, string[]> = {
	'₿': ['bitcoin', 'btc', 'crypto'],
	'🚀': ['rocket', 'moon', 'launch', 'pump', 'up', 'send'],
	'🌕': ['moon', 'full'],
	'⚡': ['bolt', 'lightning', 'zap', 'energy'],
	'🟠': ['orange', 'circle', 'coin'],
	'📈': ['chart', 'up', 'pump', 'green', 'growth'],
	'📉': ['chart', 'down', 'dump', 'red', 'loss'],
	'💎': ['diamond', 'hands', 'hodl'],
	'🙌': ['hands', 'celebrate', 'praise', 'yay'],
	'😂': ['laugh', 'lol', 'joy', 'funny', 'cry'],
	'💀': ['skull', 'dead', 'rip'],
	'😈': ['devil', 'evil', 'smirk'],
	'🤡': ['clown', 'joker'],
	'👀': ['eyes', 'look', 'watch'],
	'🔥': ['fire', 'lit', 'hot', 'flame'],
	'💯': ['hundred', 'perfect', 'score'],
	'🫡': ['salute', 'respect', 'yes'],
	'😭': ['cry', 'sob', 'sad', 'tears'],
	'🥲': ['smile', 'tear', 'bittersweet'],
	'😤': ['triumph', 'huff', 'angry'],
	'🤯': ['mind', 'blown', 'shock', 'wow'],
	'😴': ['sleep', 'tired', 'zzz'],
	'🤔': ['think', 'hmm', 'question'],
	'😳': ['flushed', 'embarrassed', 'blush'],
	'🥶': ['cold', 'freeze', 'frozen'],
	'💰': ['money', 'bag', 'rich'],
	'🤑': ['money', 'mouth', 'greed'],
	'💸': ['money', 'fly', 'spend', 'burn'],
	'🪙': ['coin', 'token'],
	'🏦': ['bank', 'finance'],
	'💥': ['boom', 'explosion', 'impact'],
	'🌪️': ['tornado', 'storm'],
	'🚨': ['alarm', 'alert', 'siren', 'warning'],
	'☠️': ['skull', 'poison', 'dead'],
	'🎮': ['game', 'controller', 'play'],
	'🏆': ['trophy', 'win', 'first'],
	'🧠': ['brain', 'smart', 'big'],
	'🍄': ['mushroom', 'shroom'],
	'❤️': ['heart', 'love', 'red'],
	'🧡': ['heart', 'love', 'orange'],
	'💜': ['heart', 'love', 'purple'],
	'🖤': ['heart', 'love', 'black'],
	'💌': ['letter', 'love', 'mail'],
	'🫶': ['heart', 'hands', 'love'],
	'✨': ['sparkle', 'shine', 'magic']
};

/** Case-insensitive sticker search over the curated packs. Matches the glyph
 *  itself (typing an emoji returns it) and the keyword table above. */
export function searchStickers(query: string): string[] {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	return ALL_STICKERS.filter((glyph) => {
		if (glyph === q) return true;
		const words = STICKER_KEYWORDS[glyph];
		// Prefix/substring of a keyword: "rock" → rocket. The reverse (query
		// containing the keyword) made "zzzz" match 😴 via "zzz".
		return !!words?.some((word) => word.includes(q));
	});
}

export const MAX_RECENT_STICKERS = 16;

/** Default motion cycled onto fresh stickers so they land feeling alive —
 * creators can always switch it off (fx is per-overlay, optional wire data). */
export const STICKER_FX_CYCLE: readonly MemeFx[] = ['pop', 'spin'];

/** True when an overlay is a sticker (single grapheme, stroke-free). */
export function isStickerOverlay(overlay: MemeTextOverlay): boolean {
	return !overlay.stroke && overlay.caps === false && isEmojiOnly(overlay.text);
}

/** Emoji-only text: at least one emoji and no other visible characters. */
export function isEmojiOnly(text: string): boolean {
	const trimmed = text.trim();
	if (!trimmed) return false;
	let sawEmoji = false;
	// Spread into codepoints (surrogate-safe). Every grapheme must be an
	// emoji-presentation codepoint — variation selectors (U+FE0F) and ZWJ
	// joins are structural and allowed, everything else disqualifies.
	const graphemes = [...trimmed];
	for (const g of graphemes) {
		if (g === '\u200d' || g === '\ufe0f') continue;
		// Bitcoin's official sign is a currency symbol rather than Unicode emoji,
		// but it is a first-class meme sticker alongside regular emoji.
		if (g === '₿') {
			sawEmoji = true;
			continue;
		}
		if (!/\p{Extended_Pictographic}|\p{Emoji_Presentation}/u.test(g)) return false;
		sawEmoji = true;
	}
	return sawEmoji;
}

/** Build a stage-ready sticker overlay at a jittered spot (avoid stacking).
 *  A default pop/spin fx rides along so stickers feel alive without setup —
 *  override with `fx` (e.g. 'none') when a still sticker is wanted. */
export function makeSticker(
	emoji: string,
	options: { index?: number; fx?: MemeFx } = {}
): MemeTextOverlay {
	const i = options.index ?? 0;
	// Rotate through pleasant anchor spots so consecutive stickers don't stack.
	const anchors = [
		{ x: 0.5, y: 0.32 },
		{ x: 0.3, y: 0.55 },
		{ x: 0.7, y: 0.55 },
		{ x: 0.5, y: 0.74 },
		{ x: 0.28, y: 0.36 },
		{ x: 0.72, y: 0.36 }
	];
	const spot = anchors[i % anchors.length]!;
	const fx = options.fx ?? STICKER_FX_CYCLE[i % STICKER_FX_CYCLE.length];
	return makeOverlay({
		text: emoji,
		x: spot.x,
		y: spot.y,
		size: 0.18,
		stroke: false,
		caps: false,
		fx
	});
}

export function parseStickerPacks(raw: unknown): StickerPack[] {
	if (!Array.isArray(raw)) return [];
	const packs: StickerPack[] = [];
	for (const item of raw.slice(0, 12)) {
		if (!item || typeof item !== 'object') continue;
		const p = item as Record<string, unknown>;
		const id = typeof p.id === 'string' ? p.id.slice(0, 32) : '';
		const label = typeof p.label === 'string' ? p.label.slice(0, 40) : '';
		const stickers = Array.isArray(p.stickers)
			? p.stickers.filter((s): s is string => typeof s === 'string').slice(0, 24)
			: [];
		if (id && label && stickers.length) packs.push({ id, label, stickers });
	}
	return packs;
}
