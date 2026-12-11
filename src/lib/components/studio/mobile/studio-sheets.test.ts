import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Sheet theming guard.
 *
 * The mobile studio was written dark-first: `text-white/70`, `bg-black/40`,
 * `border-white/15` render white-on-white on a light-theme sheet. The whole
 * shell root is `bg-black text-white`, so sheets must opt out explicitly with
 * the semantic tokens (`text-[var(--ui-text)]` etc.) — this test fails the
 * build when a literal creeps back into a `<StudioSheet>` block.
 *
 * Stage chrome, the timeline and the scrims live OUTSIDE these blocks and are
 * intentionally dark; only sheets are checked.
 */
const source = readFileSync(new URL('./StudioMobileEditor.svelte', import.meta.url), 'utf8');

function sheetBlocks(text: string): string[] {
	return [...text.matchAll(/<StudioSheet[\s\S]*?<\/StudioSheet>/g)].map((match) => match[0]);
}

describe('mobile sheets stay theme-aware', () => {
	const blocks = sheetBlocks(source);

	it('finds the sheet blocks (the regex still matches the markup)', () => {
		expect(blocks.length).toBeGreaterThanOrEqual(10);
	});

	it('keeps every sheet body free of dark-only colour literals', () => {
		// Solid `text-white` on an accent fill is allowed — the CTA case. Only
		// translucent literals (which assume a dark canvas) are banned.
		const banned: Array<[string, RegExp]> = [
			['text-white/<n>', /(?<![\w-])text-white\/\d/],
			['bg-white/<n>', /(?<![\w-])bg-white\/\d/],
			['bg-black/<n>', /(?<![\w-])bg-black\/\d/],
			['border-white/<n>', /(?<![\w-])border-white\/\d/],
			['divide-white/<n>', /(?<![\w-])divide-white\/\d/]
		];
		for (const [label, pattern] of banned) {
			const offenders = blocks.filter((block) => pattern.test(block));
			expect(offenders, `${label} found in ${offenders.length} sheet block(s)`).toHaveLength(0);
		}
	});

	it('labels sit on the text token rather than the coral accent', () => {
		// Selected chips used text-warm-600 on a warm tint (~2.1:1 in dark,
		// ~2.6:1 in light). Selection is carried by the tint + border instead.
		const offenders = blocks.filter((block) => /bg-warm-500\/\d+[^"'`]*text-warm-600/.test(block));
		expect(offenders, 'text-warm-600 on a warm tint is unreadable').toHaveLength(0);
	});
});
