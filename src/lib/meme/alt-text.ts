/**
 * NIP-31 alt text for published memes.
 *
 * The meme's captions are BURNED INTO THE PIXELS, so a screen reader gets
 * nothing from them — and an image meme with an empty public description used
 * to publish with no `alt` tag at all (`feed.postBitz` falls back to the
 * caption, which is usually blank). This module lets the creator describe the
 * meme, and can derive a good first draft from the meme itself: the visible
 * caption lines in paint order, the media kind, the exported duration.
 *
 * The suggestion is deterministic — no model, no network — because it has to
 * work offline and must never invent content that isn't in the meme.
 */

/** Same cap `feed.postBitz` / `feed.post` apply to the `alt` tag. */
export const ALT_MAX_CHARS = 200;

/** How many burned-in lines a suggestion quotes before summarising the rest. */
const ALT_MAX_LINES = 3;

export interface AltSuggestionInput {
	/** Public post description (the composer caption). */
	caption?: string;
	/** Burned-in caption lines, in paint order (top → bottom). */
	lines?: Array<string | { text?: string }>;
	mediaKind?: 'image' | 'video' | null;
	/** Length of the exported file, when it is a video. */
	durationSec?: number;
	/** A photo exported with motion (Ken Burns) still reads as video. */
	motion?: boolean;
}

function clamp(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	const space = cut.lastIndexOf(' ');
	const body = space > max * 0.5 ? cut.slice(0, space) : cut;
	return `${body.trimEnd()}…`;
}

/** Collapse whitespace and drop empties — alt text is one flat sentence. */
function flatten(value: unknown): string {
	return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/**
 * The creator's public caption, minus things that describe nothing: bare
 * hashtags and @mentions ("#bitz #gm" is not alt text). If nothing meaningful
 * is left, the caption is not offered as a suggestion.
 */
function meaningfulCaption(caption: unknown): string {
	const flat = flatten(caption);
	if (!flat) return '';
	const stripped = flat
		.replace(/(?:^|\s)[#@][\p{L}\p{N}_-]+/gu, ' ')
		.replace(/\bnostr:(?:npub|nprofile|note|nevent)1[0-9a-z]+/gi, ' ')
		.replace(/https?:\/\/\S+/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return stripped.length >= 2 ? stripped : '';
}

function lineTexts(lines: AltSuggestionInput['lines']): string[] {
	if (!Array.isArray(lines)) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const line of lines) {
		const text = flatten(typeof line === 'string' ? line : line?.text);
		if (!text) continue;
		const key = text.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(text);
	}
	return out;
}

/**
 * Trim, collapse and clamp creator-authored alt text. Returns `undefined` for
 * anything unusable so callers can fall back to the suggestion instead of
 * publishing an empty `alt` tag.
 */
export function normalizeAltText(raw: unknown): string | undefined {
	const flat = flatten(raw);
	return flat ? clamp(flat, ALT_MAX_CHARS) : undefined;
}

/**
 * A short description of the meme for screen readers, built only from what the
 * meme actually contains. Preference order: burned-in captions (the thing a
 * sighted viewer reads) → the public caption → a bare media description.
 */
export function suggestAltText(input: AltSuggestionInput = {}): string {
	const lines = lineTexts(input.lines);
	const asVideo =
		input.mediaKind === 'video' || (input.mediaKind !== null && input.motion === true);
	const seconds =
		asVideo && Number.isFinite(input.durationSec) && (input.durationSec ?? 0) >= 1
			? Math.round(input.durationSec as number)
			: 0;
	const subject = asVideo
		? seconds
			? `A ${seconds}-second video meme`
			: 'A video meme'
		: 'A meme image';

	if (lines.length) {
		const shown = lines.slice(0, ALT_MAX_LINES).map((line) => `“${line}”`);
		const joined =
			shown.length === 1
				? shown[0]
				: `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
		const more = lines.length > ALT_MAX_LINES ? ` (+${lines.length - ALT_MAX_LINES} more)` : '';
		return clamp(`${subject} with the text ${joined}${more}.`, ALT_MAX_CHARS);
	}

	const caption = meaningfulCaption(input.caption);
	if (caption) return clamp(caption, ALT_MAX_CHARS);

	return `${subject}.`;
}
