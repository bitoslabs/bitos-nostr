/**
 * Helpers for the publish draft (the caption under the post, not the burned-in
 * meme captions). Shared by both studio shells and the AI tool host so the
 * assistant reads exactly what the composer shows.
 */

/** Character cap `MemePostCaption` enforces by default. */
export const POST_CAPTION_LIMIT = 1000;

/** Lowercase, deduped hashtags in a caption, without the leading `#`. */
export function hashtagsOf(text: string): string[] {
	const seen = new Set<string>();
	for (const match of text.matchAll(/#([\p{L}\p{N}_-]+)/gu)) {
		const tag = match[1]?.toLowerCase();
		if (tag) seen.add(tag);
	}
	return [...seen];
}
