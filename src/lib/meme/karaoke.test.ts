import { describe, expect, it } from 'vitest';
import {
	KARAOKE_MS_PER_WORD,
	karaokeLitCount,
	karaokePlan,
	karaokeSegments,
	karaokeWords,
	suggestedKaraokeWindow
} from './karaoke';

/**
 * Karaoke pacing decides whether a caption reads like a person talking or like
 * a slot machine, and the preview/export agreement depends on this plan being
 * deterministic — so the maths is pinned here.
 */
describe('karaokePlan', () => {
	it('spreads the window over the words and lands on the end boundary', () => {
		const plan = karaokePlan('one two three', 1000, 4000);
		expect(plan.map((w) => w.text)).toEqual(['one', 'two', 'three']);
		expect(plan[0]!.startMs).toBe(1000);
		expect(plan.at(-1)!.endMs).toBe(4000);
		// Contiguous: no gaps, no overlaps.
		for (let i = 1; i < plan.length; i++) expect(plan[i]!.startMs).toBe(plan[i - 1]!.endMs);
	});

	it('gives long words more screen time than short ones', () => {
		const plan = karaokePlan('a extraordinarily', 0, 1000);
		const first = plan[0]!.endMs - plan[0]!.startMs;
		const second = plan[1]!.endMs - plan[1]!.startMs;
		expect(second).toBeGreaterThan(first * 5);
	});

	it('charges nothing for punctuation', () => {
		const plain = karaokePlan('wait now', 0, 1000);
		const punctuated = karaokePlan('"wait—" now', 0, 1000);
		expect(punctuated[0]!.endMs - punctuated[0]!.startMs).toBeCloseTo(
			plain[0]!.endMs - plain[0]!.startMs,
			-1
		);
	});

	it('refuses to pace an untimed or empty caption', () => {
		expect(karaokePlan('no window', undefined, undefined)).toEqual([]);
		expect(karaokePlan('half window', 500, undefined)).toEqual([]);
		expect(karaokePlan('inverted', 900, 400)).toEqual([]);
		expect(karaokePlan('   ', 0, 1000)).toEqual([]);
	});

	it('keeps every slice non-negative when words outnumber milliseconds', () => {
		const plan = karaokePlan('a b c d e f g h i j', 0, 3);
		expect(plan).toHaveLength(10);
		for (const word of plan) expect(word.endMs).toBeGreaterThanOrEqual(word.startMs);
	});
});

describe('karaokeLitCount', () => {
	const plan = karaokePlan('aa bb cc', 0, 300);

	it('lights the first word at the window start', () => {
		expect(karaokeLitCount(plan, 0)).toBe(1);
	});

	it('advances at each boundary and stops at the end', () => {
		expect(karaokeLitCount(plan, plan[1]!.startMs - 1)).toBe(1);
		expect(karaokeLitCount(plan, plan[1]!.startMs)).toBe(2);
		expect(karaokeLitCount(plan, 300)).toBe(3);
		expect(karaokeLitCount(plan, 9999)).toBe(3);
	});

	it('is zero before the window opens', () => {
		expect(karaokeLitCount(plan, -1)).toBe(0);
	});
});

describe('karaokeSegments', () => {
	it('keeps newlines and double spaces out of the word indices', () => {
		const segments = karaokeSegments('hi  there\nyou');
		expect(segments.filter((s) => s.wordIndex !== null).map((s) => s.text)).toEqual([
			'hi',
			'there',
			'you'
		]);
		// Reassembling the segments reproduces the text exactly.
		expect(segments.map((s) => s.text).join('')).toBe('hi  there\nyou');
	});

	it('handles empty and whitespace-only text', () => {
		expect(karaokeSegments('')).toEqual([]);
		expect(karaokeSegments('  ')).toEqual([{ text: '  ', wordIndex: null }]);
	});
});

describe('suggestedKaraokeWindow', () => {
	it('fills a missing end from the word count', () => {
		const window = suggestedKaraokeWindow('one two three four');
		expect(window.startMs).toBe(0);
		expect(window.endMs).toBe(4 * KARAOKE_MS_PER_WORD);
	});

	it('keeps an existing window and keeps the floor', () => {
		expect(suggestedKaraokeWindow('hey now', 2000, 9000)).toEqual({
			startMs: 2000,
			endMs: 9000
		});
		expect(suggestedKaraokeWindow('a', 500).endMs).toBe(500 + 900);
	});
});

describe('karaokeWords', () => {
	it('splits on any whitespace', () => {
		expect(karaokeWords('one\ttwo\n three')).toEqual(['one', 'two', 'three']);
	});
});
