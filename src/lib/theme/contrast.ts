/**
 * Accent legibility.
 *
 * The accent (`--color-primary-*`) is the user's pick, and the palettes were
 * designed as fills — several of their 500 steps are unreadable as TEXT on a
 * light page (the orange accent measures 2.8:1 on white). Rather than hand-pick
 * a "link shade" per palette, pick it from the scale with the same WCAG maths
 * the palette guard uses, per background.
 */

export type AccentShade =
	'50' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950';

export type AccentScaleLike = Partial<Record<AccentShade, string>>;

/** Minimum contrast for accent text (WCAG AA, normal size). */
export const LINK_CONTRAST_MIN = 4.5;

function channels(hex: string): [number, number, number] | null {
	const raw = hex.trim();
	const match = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
	if (!match) return null;
	let value = match[1]!;
	if (value.length === 3)
		value = value
			.split('')
			.map((c) => c + c)
			.join('');
	const n = (i: number) => parseInt(value.slice(i, i + 2), 16);
	return [n(0), n(2), n(4)];
}

function channelLuminance(value: number): number {
	const s = value / 255;
	return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number | null {
	const rgb = channels(hex);
	if (!rgb) return null;
	return (
		0.2126 * channelLuminance(rgb[0]) +
		0.7152 * channelLuminance(rgb[1]) +
		0.0722 * channelLuminance(rgb[2])
	);
}

export function contrastRatio(a: string, b: string): number | null {
	const la = relativeLuminance(a);
	const lb = relativeLuminance(b);
	if (la === null || lb === null) return null;
	const [hi, lo] = la > lb ? [la, lb] : [lb, la];
	return (hi + 0.05) / (lo + 0.05);
}

/**
 * The shade of an accent to use as TEXT on `background`.
 *
 * Candidates are tried outward from the palette's own 500 (the designer's
 * intent) so the result stays as close to the brand step as the contrast
 * allows: 600, 700, 800, then lighter odds if the page itself is dark. If
 * nothing clears the bar the highest-contrast shade wins, so the result is
 * always the best available rather than the first tried.
 */
export function readableAccentShade(
	scale: AccentScaleLike,
	background: string,
	min = LINK_CONTRAST_MIN
): { shade: AccentShade; color: string; ratio: number } | null {
	const order: AccentShade[] = [
		'500',
		'600',
		'700',
		'800',
		'900',
		'950',
		'400',
		'300',
		'200',
		'100',
		'50'
	];
	let best: { shade: AccentShade; color: string; ratio: number } | null = null;
	for (const shade of order) {
		const color = scale[shade];
		if (!color) continue;
		const ratio = contrastRatio(color, background);
		if (ratio === null) continue;
		if (!best || ratio > best.ratio) best = { shade, color, ratio };
		if (ratio >= min) return { shade, color, ratio };
	}
	return best;
}

/** Convenience: the colour only (null when the scale has nothing usable). */
export function readableAccentColor(scale: AccentScaleLike, background: string): string | null {
	return readableAccentShade(scale, background)?.color ?? null;
}

/**
 * HSL → RGB (h in degrees, s/l in 0–100). Used for the avatar fallback, whose
 * background is generated as `hsl(hue 70% 50%)` and then needs a legible
 * foreground: white initials measured 1.7:1 on the lime hue.
 */
export function hslToHex(h: number, s: number, l: number): string {
	const sat = Math.min(100, Math.max(0, s)) / 100;
	const light = Math.min(100, Math.max(0, l)) / 100;
	const k = (n: number) => (n + h / 30) % 12;
	const a = sat * Math.min(light, 1 - light);
	const channel = (n: number) =>
		light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	const to255 = (v: number) =>
		Math.round(Math.min(1, Math.max(0, v)) * 255)
			.toString(16)
			.padStart(2, '0');
	return `#${to255(channel(0))}${to255(channel(8))}${to255(channel(4))}`;
}

/** The two foregrounds an avatar may use, picked for contrast. */
export const AVATAR_INK = {
	light: '#ffffff',
	dark: '#111318'
} as const;

/**
 * The legible foreground for a background colour: whichever of white / near
 * black has the higher contrast. Never returns something worse than the better
 * of the two, so a pale lime avatar gets dark initials and a deep blue keeps
 * white ones.
 */
export function bestTextOn(background: string): string {
	const white = contrastRatio(AVATAR_INK.light, background) ?? 0;
	const dark = contrastRatio(AVATAR_INK.dark, background) ?? 0;
	return dark > white ? AVATAR_INK.dark : AVATAR_INK.light;
}

/** Convenience for the generated avatar fill (`hsl(hue 70% 50%)`). */
export function avatarInkForHue(hue: number, saturation = 70, lightness = 50): string {
	return bestTextOn(hslToHex(hue, saturation, lightness));
}

/** HSL hue of a hex colour (0–360), used to prove a nudge kept identity. */
export function hslHueOf(hex: string): number | null {
	const rgb = channels(hex);
	if (!rgb) return null;
	const [r, g, b] = rgb.map((value) => value / 255) as [number, number, number];
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const delta = max - min;
	if (delta === 0) return 0;
	let hue: number;
	if (max === r) hue = ((g - b) / delta) % 6;
	else if (max === g) hue = (b - r) / delta + 2;
	else hue = (r - g) / delta + 4;
	hue *= 60;
	return hue < 0 ? hue + 360 : hue;
}

export interface AvatarTone {
	background: string;
	ink: string;
	ratio: number;
}

/**
 * A legible generated avatar.
 *
 * `hsl(hue 70% 50%)` is the identity colour, but for a few hues the better of
 * white / near-black ink still lands under 4.5:1 as normal-size initials (the
 * lime and some magenta hues measured ~4.4). Nudge LIGHTNESS — keeping hue and
 * saturation so the person's colour survives — until the chosen ink clears AA,
 * preferring the smallest nudge.
 */
export function avatarToneForHue(hue: number, saturation = 70, lightness = 50): AvatarTone {
	const steps = [0, 6, -6, 12, -12, 18, -18, 24, -24, 30, -30, 36, -36];
	let best: AvatarTone | null = null;
	for (const delta of steps) {
		const l = Math.min(92, Math.max(18, lightness + delta));
		const background = hslToHex(hue, saturation, l);
		const ink = bestTextOn(background);
		const ratio = contrastRatio(ink, background) ?? 0;
		if (!best || ratio > best.ratio) best = { background, ink, ratio };
		if (ratio >= LINK_CONTRAST_MIN) return { background, ink, ratio };
	}
	return best!;
}
