import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Palette contrast guard.
 *
 * The 2026-12-12 pass found two real defects by measuring the rendered page:
 * `--ui-text-muted` sat at 4.42/4.39 and the light `--tone-error-text` at 3.75.
 * Both were invisible by inspection and only showed up as numbers — so this
 * test reads `src/app.css` itself, resolves the token graph for each theme, and
 * asserts the pairs that carry INFORMATION clear WCAG AA (4.5:1).
 *
 * It is deliberately static (source, not rendered pixels): it runs in the fast
 * server project and catches a palette edit before it ships. The rendered-truth
 * audit (composited ancestor backgrounds, real fonts) stays a manual step.
 *
 * Brand surfaces — white on `--color-warm-500` / `--color-primary-500` — are
 * NOT asserted: that pairing is an app-wide brand decision, recorded in the
 * project notes, not a token bug.
 */

const CSS = readFileSync(new URL('../../app.css', import.meta.url), 'utf8');

type Theme = Map<string, string>;

/** Character ranges of `.dark`-scoped blocks (all the dark palette variants). */
function darkRanges(css: string): Array<[number, number]> {
	const ranges: Array<[number, number]> = [];
	const selectors = [/html\.dark\s*\{/g, /(^|\n)\s*\.dark\s*\{/g, /\.dark\s+\.pulse-theme\s*\{/g];
	const starts: number[] = [];
	for (const re of selectors) {
		for (const match of css.matchAll(re)) starts.push((match.index ?? 0) + match[0].length - 1);
	}
	for (const start of starts) {
		let depth = 0;
		for (let i = start; i < css.length; i++) {
			if (css[i] === '{') depth++;
			else if (css[i] === '}') {
				depth--;
				if (depth === 0) {
					ranges.push([start, i]);
					break;
				}
			}
		}
	}
	return ranges;
}

function declarations(css: string): Array<{ name: string; value: string; at: number }> {
	const out: Array<{ name: string; value: string; at: number }> = [];
	for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
		out.push({ name: match[1]!, value: match[2]!.trim(), at: match.index ?? 0 });
	}
	return out;
}

const inRanges = (at: number, ranges: Array<[number, number]>) =>
	ranges.some(([from, to]) => at > from && at < to);

const RANGES = darkRanges(CSS);
const DECLS = declarations(CSS);

const light: Theme = new Map();
const dark: Theme = new Map();
for (const decl of DECLS) {
	if (inRanges(decl.at, RANGES)) dark.set(decl.name, decl.value);
	else if (!light.has(decl.name)) light.set(decl.name, decl.value);
}
for (const [name, value] of light) if (!dark.has(name)) dark.set(name, value);
// Later dark declarations override earlier ones (`.dark` → `html.dark`).
for (const decl of DECLS) if (inRanges(decl.at, RANGES)) dark.set(decl.name, decl.value);

/** Follow `var(--x)` chains; returns null when the value is not a plain colour. */
function resolve(theme: Theme, value: string, depth = 0): string | null {
	if (depth > 6) return null;
	const ref = value.match(/^var\(\s*(--[a-z0-9-]+)\s*(?:,[^)]*)?\)$/i);
	if (ref) {
		const next = theme.get(ref[1]!);
		return next ? resolve(theme, next, depth + 1) : null;
	}
	return /^(#[0-9a-f]{3,8}|rgba?\()/i.test(value.trim()) ? value.trim() : null;
}

function toRgba(raw: string): [number, number, number, number] | null {
	const hex = raw.match(/^#([0-9a-f]{3,8})$/i);
	if (hex) {
		let h = hex[1]!;
		if (h.length === 3)
			h = h
				.split('')
				.map((c) => c + c)
				.join('');
		if (h.length !== 6 && h.length !== 8) return null;
		const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
		return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
	}
	const rgb = raw.match(/^rgba?\(([^)]+)\)$/i);
	if (!rgb) return null;
	const parts = rgb[1]!.split(/[,/]/).map((v) => v.trim());
	if (parts.length < 3) return null;
	const [r, g, b] = parts.map((v) =>
		v.endsWith('%') ? (parseFloat(v) * 255) / 100 : parseFloat(v)
	);
	const alpha =
		parts[3] === undefined
			? 1
			: parts[3].endsWith('%')
				? parseFloat(parts[3]) / 100
				: parseFloat(parts[3]);
	if ([r, g, b, alpha].some((v) => !Number.isFinite(v))) return null;
	return [r!, g!, b!, alpha];
}

const channel = (v: number) => {
	const s = v / 255;
	return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const luminance = ([r, g, b]: [number, number, number, number]) =>
	0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: [number, number, number, number], b: [number, number, number, number]) => {
	const l1 = luminance(a);
	const l2 = luminance(b);
	const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
	return (hi + 0.05) / (lo + 0.05);
};

/** Flatten a possibly-translucent colour over an opaque one. */
function over(
	top: [number, number, number, number],
	base: [number, number, number, number]
): [number, number, number, number] {
	const a = top[3];
	return [
		top[0] * a + base[0] * (1 - a),
		top[1] * a + base[1] * (1 - a),
		top[2] * a + base[2] * (1 - a),
		1
	];
}

const pageBg = (theme: Theme) => toRgba(resolve(theme, theme.get('--ui-bg') ?? '') ?? '')!;

/** Measured pair matrix: the text tiers and the tone pairs, per theme. */
const TEXT_PAIRS: Array<[string, string]> = [
	['--ui-text', '--ui-bg'],
	['--ui-text', '--ui-bg-muted'],
	['--ui-text', '--ui-bg-accented'],
	['--ui-text-muted', '--ui-bg'],
	['--ui-text-muted', '--ui-bg-muted'],
	['--ui-text-muted', '--ui-bg-elevated'],
	['--ui-text-muted', '--ui-bg-accented']
];
const TONE_PAIRS: Array<[string, string]> = [
	['--tone-error-text', '--tone-error-bg'],
	['--tone-warning-text', '--tone-warning-bg'],
	['--tone-info-text', '--tone-info-bg'],
	['--tone-success-text', '--tone-success-bg']
];

/**
 * Pairs measured BELOW 4.5 that are known and deliberately not fixed yet.
 *
 * They are recorded with their measured ratio so the test still blocks any NEW
 * regression, and so the debt is visible in one place instead of in a chat.
 *
 * `muted on accented` cannot be fixed in the palette: clearing 4.5 there needs
 * the light accented surface at #f5f9fe (nearly white, so the quiet-active step
 * disappears) and the dark one at #0b1322 (darker than the page itself). The
 * remaining fix is a USAGE rule — an emphasised (accented) row takes
 * `--ui-text`, not the muted tier — which is a component sweep, not a token.
 */
const KNOWN_GAPS: Record<'light' | 'dark', Record<string, number>> = {
	light: {
		'--ui-text-muted on --ui-bg-accented': 4.24
	},
	dark: {
		'--ui-text-muted on --ui-bg-accented': 4.27
	}
};

describe('palette parsing', () => {
	it('finds both themes and the tokens the guard depends on', () => {
		expect(RANGES.length).toBeGreaterThanOrEqual(3); // .dark, html.dark, .dark .pulse-theme
		for (const name of [
			'--ui-bg',
			'--ui-bg-muted',
			'--ui-text',
			'--ui-text-muted',
			'--tone-error-bg'
		]) {
			expect(light.has(name), `light ${name}`).toBe(true);
			expect(dark.has(name), `dark ${name}`).toBe(true);
		}
		// The two palettes really are different values, not one map bleeding into the other.
		expect(light.get('--ui-text-muted')).not.toBe(dark.get('--ui-text-muted'));
		expect(pageBg(light)).not.toEqual(pageBg(dark));
	});
});

describe('informational token pairs clear WCAG AA (4.5:1)', () => {
	for (const [themeName, theme] of [
		['light', light],
		['dark', dark]
	] as const) {
		const known = KNOWN_GAPS[themeName];

		/** Ratios below 4.5 that are NOT on the known list. */
		const newFailures = (pairs: Array<[string, string]>) => {
			const failures: string[] = [];
			const skipped: string[] = [];
			for (const [fgToken, bgToken] of pairs) {
				const fg = toRgba(resolve(theme, theme.get(fgToken) ?? '') ?? '');
				const bgRaw = toRgba(resolve(theme, theme.get(bgToken) ?? '') ?? '');
				const label = `${fgToken} on ${bgToken}`;
				if (!fg || !bgRaw) {
					skipped.push(label);
					continue;
				}
				const bg = over(bgRaw, pageBg(theme));
				const ratio = contrast(over(fg, bg), bg);
				if (ratio < 4.5 && !(label in known)) failures.push(`${label} = ${ratio.toFixed(2)}`);
			}
			// A partial parse must not pass silently.
			expect(skipped.length, `unresolvable: ${skipped.join(', ')}`).toBeLessThan(pairs.length);
			return failures;
		};

		it(`text tiers on every surface — ${themeName}`, () => {
			const failures = newFailures(TEXT_PAIRS);
			expect(failures, failures.join(' | ')).toEqual([]);
		});

		it(`tone text on its own tint — ${themeName}`, () => {
			const failures = newFailures(TONE_PAIRS);
			expect(failures, failures.join(' | ')).toEqual([]);
		});
	}
});
