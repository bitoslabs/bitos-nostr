/**
 * Word-level karaoke captions — the caption lights up word by word instead of
 * appearing as one block. There is no per-word timing to author: the caption's
 * visibility window IS the performance, and each word gets a slice of it
 * weighted by its length, so "extraordinary" holds longer than "a".
 *
 * Everything here is pure and deterministic so the live preview (DOM spans) and
 * the export (canvas fills) highlight the same word at the same millisecond.
 */

/** Spoken-word highlight — yellow reads on both black and white backgrounds. */
export const DEFAULT_KARAOKE_COLOR = '#ffe14d';
/** Highlight colours offered in the caption panel (first = default). */
export const KARAOKE_COLORS = ['#ffe14d', '#ff755f', '#a3e635', '#22d3ee', '#ffffff'] as const;
/** Roughly how long a word wants to stay lit when the window is auto-sized. */
export const KARAOKE_MS_PER_WORD = 320;
/** Shortest window a karaoke caption gets (one long word still reads). */
export const KARAOKE_MIN_WINDOW_MS = 900;

export interface KaraokeWord {
	text: string;
	startMs: number;
	endMs: number;
}

/** One render chunk: a word (with its index) or the whitespace between words. */
export interface KaraokeSegment {
	text: string;
	/** Word position, or null for separators (spaces/newlines). */
	wordIndex: number | null;
}

/** Words in drawing order — the same split `wrapLines` uses. */
export function karaokeWords(text: string): string[] {
	return text.split(/\s+/).filter(Boolean);
}

/**
 * Weight a word by its readable characters: punctuation and quotes are free so
 * `"wait—"` doesn't get three times the screen time.
 */
function wordWeight(word: string): number {
	const readable = word.replace(/[^\p{L}\p{N}]/gu, '');
	return Math.max(1, readable.length);
}

/**
 * Distribute `[startMs, endMs)` over the words by weight. Returns [] when the
 * caption has no usable window — karaoke is a timed effect, so an untimed
 * caption simply paints as a block.
 */
export function karaokePlan(text: string, startMs?: number, endMs?: number): KaraokeWord[] {
	const words = karaokeWords(text);
	if (!words.length) return [];
	if (startMs === undefined || endMs === undefined) return [];
	const span = endMs - startMs;
	if (!(span > 0)) return [];
	const total = words.reduce((sum, word) => sum + wordWeight(word), 0);
	let carried = 0;
	return words.map((word, i) => {
		const from = startMs + Math.round((carried / total) * span);
		carried += wordWeight(word);
		const to = i === words.length - 1 ? endMs : startMs + Math.round((carried / total) * span);
		return { text: word, startMs: from, endMs: Math.max(to, from) };
	});
}

/**
 * How many words are "sung" at `atMs` — a word lights the instant its slice
 * starts, so the first word is already lit at the window's first frame.
 */
export function karaokeLitCount(plan: KaraokeWord[], atMs: number): number {
	let lit = 0;
	for (const word of plan) {
		if (word.startMs > atMs) break;
		lit++;
	}
	return lit;
}

/**
 * Split text into words + the exact whitespace between them, so a DOM preview
 * can wrap words in spans without reflowing the text (newlines survive).
 */
export function karaokeSegments(text: string): KaraokeSegment[] {
	const segments: KaraokeSegment[] = [];
	const re = /(\s+)/;
	let wordIndex = 0;
	for (const part of text.split(re)) {
		if (!part) continue;
		if (/^\s+$/.test(part)) segments.push({ text: part, wordIndex: null });
		else segments.push({ text: part, wordIndex: wordIndex++ });
	}
	return segments;
}

/**
 * The window to give a caption when karaoke is switched on and it has none:
 * keep whatever edge the creator already set, fill in the other one from the
 * word count.
 */
export function suggestedKaraokeWindow(
	text: string,
	startMs?: number,
	endMs?: number
): { startMs: number; endMs: number } {
	const start = startMs ?? 0;
	const wanted = Math.max(KARAOKE_MIN_WINDOW_MS, karaokeWords(text).length * KARAOKE_MS_PER_WORD);
	const end = endMs !== undefined && endMs > start ? endMs : start + wanted;
	return { startMs: start, endMs: end };
}
