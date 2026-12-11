/**
 * Background removal for image layers — "cut out the solid background".
 *
 * The layer keeps its original URL; only a `bg` hint (corner color + tolerance)
 * is stored, so drafts/remix stay tiny and the cut-out can always be
 * re-derived. The pixel work lives here (pure) and is cached per source.
 */

export interface RgbaImage {
	data: Uint8ClampedArray;
	width: number;
	height: number;
}

export interface Rgb {
	r: number;
	g: number;
	b: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHexColor(value: string): Rgb | null {
	if (!HEX.test(value)) return null;
	const hex = value.slice(1);
	const full =
		hex.length === 3
			? hex
					.split('')
					.map((char) => char + char)
					.join('')
			: hex;
	return {
		r: parseInt(full.slice(0, 2), 16),
		g: parseInt(full.slice(2, 4), 16),
		b: parseInt(full.slice(4, 6), 16)
	};
}

/**
 * Dominant color of the image border (the background is almost always what
 * touches the edges). Samples a sparse grid so 4K stickers stay instant.
 */
export function cornerColor(image: RgbaImage): Rgb {
	const { data, width, height } = image;
	let r = 0;
	let g = 0;
	let b = 0;
	let count = 0;
	const add = (x: number, y: number) => {
		const i = (y * width + x) * 4;
		if (data[i + 3]! < 8) return; // already transparent
		r += data[i]!;
		g += data[i + 1]!;
		b += data[i + 2]!;
		count++;
	};
	const stepX = Math.max(1, Math.floor(width / 24));
	const stepY = Math.max(1, Math.floor(height / 24));
	for (let x = 0; x < width; x += stepX) {
		add(x, 0);
		add(x, height - 1);
	}
	for (let y = 0; y < height; y += stepY) {
		add(0, y);
		add(width - 1, y);
	}
	if (!count) return { r: 255, g: 255, b: 255 };
	return { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) };
}

/**
 * Flood-fill the background away, starting from every border pixel that is
 * within `tolerance` (0–100) of `color`. Only connected regions are cleared,
 * so a same-colored subject in the middle survives. Mutates and returns the
 * alpha-removed data (callers own their ImageData).
 */
export function removeBackground(
	image: RgbaImage,
	color: Rgb,
	tolerance: number
): { removed: number } {
	const { data, width, height } = image;
	const limit = Math.max(0, Math.min(100, tolerance)) * 2.55;
	const limitSq = limit * limit;
	const visited = new Uint8Array(width * height);
	const stack: number[] = [];
	const matches = (px: number): boolean => {
		const i = px * 4;
		if (data[i + 3]! < 8) return false; // already transparent — nothing to do
		const dr = data[i]! - color.r;
		const dg = data[i + 1]! - color.g;
		const db = data[i + 2]! - color.b;
		return dr * dr + dg * dg + db * db <= limitSq;
	};
	const push = (px: number) => {
		if (visited[px]) return;
		visited[px] = 1;
		if (matches(px)) {
			stack.push(px);
			data[px * 4 + 3] = 0;
		}
	};
	for (let x = 0; x < width; x++) {
		push(x);
		push((height - 1) * width + x);
	}
	for (let y = 0; y < height; y++) {
		push(y * width);
		push(y * width + width - 1);
	}
	let removed = 0;
	while (stack.length) {
		const px = stack.pop()!;
		removed++;
		const x = px % width;
		const y = (px - x) / width;
		if (x > 0) push(px - 1);
		if (x < width - 1) push(px + 1);
		if (y > 0) push(px - width);
		if (y < height - 1) push(px + width);
	}
	// Soften the cut edge: average alpha across the 3×3 neighbourhood for
	// pixels within one step of the boundary. Kills the stair-step aliasing a
	// binary flood fill leaves on diagonals without touching the interior.
	const alpha = new Uint8ClampedArray(width * height);
	for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * width + x;
			let nearEdge = false;
			for (let dy = -1; dy <= 1 && !nearEdge; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx;
					const ny = y + dy;
					if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
					if (alpha[ny * width + nx] !== alpha[i]) {
						nearEdge = true;
						break;
					}
				}
			}
			if (!nearEdge) continue;
			let sum = 0;
			let count = 0;
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx;
					const ny = y + dy;
					if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
					sum += alpha[ny * width + nx]!;
					count++;
				}
			}
			data[i * 4 + 3] = Math.round(sum / count);
		}
	}
	return { removed };
}

/** `#rrggbb` for a sampled color (lowercase, schema-valid). */
export function rgbToHex(color: Rgb): string {
	const part = (value: number) =>
		Math.max(0, Math.min(255, Math.round(value)))
			.toString(16)
			.padStart(2, '0');
	return `#${part(color.r)}${part(color.g)}${part(color.b)}`;
}
