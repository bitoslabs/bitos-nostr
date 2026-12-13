import { describe, expect, it } from 'vitest';
import { ALT_MAX_CHARS, normalizeAltText, suggestAltText } from './alt-text';

/**
 * Alt text is what a blind follower actually receives, so the suggestion rules
 * are pinned here: quote the burned-in text (that is the meme), never quote
 * hashtags, and always produce something rather than an empty tag.
 */
describe('normalizeAltText', () => {
	it('flattens whitespace and trims', () => {
		expect(normalizeAltText('  a\n\ncat\ton  a   mat ')).toBe('a cat on a mat');
	});

	it('rejects empty and non-string input so callers can fall back', () => {
		expect(normalizeAltText('')).toBeUndefined();
		expect(normalizeAltText('   \n ')).toBeUndefined();
		expect(normalizeAltText(null)).toBeUndefined();
		expect(normalizeAltText(42)).toBeUndefined();
	});

	it('clamps to the wire cap at a word boundary', () => {
		const long = 'word '.repeat(100).trim();
		const out = normalizeAltText(long)!;
		expect(out.length).toBeLessThanOrEqual(ALT_MAX_CHARS);
		expect(out.endsWith('…')).toBe(true);
		expect(out.endsWith(' …')).toBe(false);
	});
});

describe('suggestAltText', () => {
	it('quotes the burned-in captions in paint order', () => {
		expect(
			suggestAltText({
				lines: [{ text: 'WHEN THE CODE COMPILES' }, { text: 'ON THE FIRST TRY' }],
				mediaKind: 'image'
			})
		).toBe('A meme image with the text “WHEN THE CODE COMPILES” and “ON THE FIRST TRY”.');
	});

	it('handles one, three and many lines', () => {
		expect(suggestAltText({ lines: ['top'], mediaKind: 'image' })).toBe(
			'A meme image with the text “top”.'
		);
		expect(suggestAltText({ lines: ['a', 'b', 'c'], mediaKind: 'image' })).toBe(
			'A meme image with the text “a”, “b” and “c”.'
		);
		expect(suggestAltText({ lines: ['a', 'b', 'c', 'd', 'e'], mediaKind: 'image' })).toBe(
			'A meme image with the text “a”, “b” and “c” (+2 more).'
		);
	});

	it('names the exported length for a video', () => {
		expect(suggestAltText({ lines: ['gm'], mediaKind: 'video', durationSec: 6.4 })).toBe(
			'A 6-second video meme with the text “gm”.'
		);
	});

	it('treats a motion photo as video', () => {
		expect(
			suggestAltText({ lines: ['gm'], mediaKind: 'image', motion: true, durationSec: 3 })
		).toBe('A 3-second video meme with the text “gm”.');
	});

	it('skips empty and duplicate lines', () => {
		expect(suggestAltText({ lines: ['', '  ', 'same', 'SAME'], mediaKind: 'image' })).toBe(
			'A meme image with the text “same”.'
		);
	});

	it('falls back to the caption when nothing is burned in', () => {
		expect(suggestAltText({ caption: 'my cat judging me', mediaKind: 'image' })).toBe(
			'my cat judging me'
		);
	});

	it('does not suggest a caption made only of hashtags or links', () => {
		expect(suggestAltText({ caption: '#bitz #gm #nostr', mediaKind: 'image' })).toBe(
			'A meme image.'
		);
		expect(suggestAltText({ caption: 'https://example.com/x', mediaKind: 'video' })).toBe(
			'A video meme.'
		);
	});

	it('keeps the words in a caption that mixes tags with text', () => {
		expect(suggestAltText({ caption: '#gm my cat judging me', mediaKind: 'image' })).toBe(
			'my cat judging me'
		);
	});

	it('always returns something, even with no input at all', () => {
		expect(suggestAltText()).toBe('A meme image.');
		expect(suggestAltText({ mediaKind: null })).toBe('A meme image.');
	});

	it('stays inside the wire cap even with long captions', () => {
		const out = suggestAltText({
			lines: ['x'.repeat(180), 'y'.repeat(180)],
			mediaKind: 'video',
			durationSec: 12
		});
		expect(out.length).toBeLessThanOrEqual(ALT_MAX_CHARS);
	});
});
