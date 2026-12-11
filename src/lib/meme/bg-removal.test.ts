import { describe, expect, it } from 'vitest';
import {
	cornerColor,
	parseHexColor,
	removeBackground,
	rgbToHex,
	type RgbaImage
} from './bg-removal';

/** Build a small image: white canvas with a red square in the middle. */
function redSquareOnWhite(size = 8, inset = 2): RgbaImage {
	const data = new Uint8ClampedArray(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const i = (y * size + x) * 4;
			const middle = x >= inset && x < size - inset && y >= inset && y < size - inset;
			data[i] = middle ? 255 : 255;
			data[i + 1] = middle ? 0 : 255;
			data[i + 2] = middle ? 0 : 255;
			data[i + 3] = 255;
		}
	}
	return { data, width: size, height: size };
}

function alphaAt(image: RgbaImage, x: number, y: number): number {
	return image.data[(y * image.width + x) * 4 + 3]!;
}

describe('parseHexColor', () => {
	it('parses 3- and 6-digit hex', () => {
		expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
		expect(parseHexColor('#10f0a0')).toEqual({ r: 16, g: 240, b: 160 });
	});

	it('rejects junk', () => {
		expect(parseHexColor('white')).toBeNull();
		expect(parseHexColor('#12345')).toBeNull();
	});
});

describe('cornerColor', () => {
	it('reads the background from the border, ignoring the subject', () => {
		expect(cornerColor(redSquareOnWhite())).toEqual({ r: 255, g: 255, b: 255 });
	});
});

describe('removeBackground', () => {
	it('clears the connected border region only', () => {
		const image = redSquareOnWhite(8, 2);
		const { removed } = removeBackground(image, { r: 255, g: 255, b: 255 }, 10);
		expect(removed).toBe(8 * 8 - 4 * 4); // the white ring, not the square
		expect(alphaAt(image, 0, 0)).toBe(0);
		expect(alphaAt(image, 4, 4)).toBe(255); // subject survives
	});

	it('leaves everything when the tolerance is too tight', () => {
		const image = redSquareOnWhite(6, 1);
		const { removed } = removeBackground(image, { r: 0, g: 0, b: 0 }, 5);
		expect(removed).toBe(0);
		expect(alphaAt(image, 0, 0)).toBe(255);
	});

	it('treats already-transparent pixels as done', () => {
		const image = redSquareOnWhite(4, 1);
		image.data[3] = 0; // top-left already transparent
		const { removed } = removeBackground(image, { r: 255, g: 255, b: 255 }, 10);
		// 16 pixels - 4 subject = 12 white; the transparent corner is excluded.
		expect(removed).toBe(11);
	});

	it('softens the cut edge instead of leaving a binary step', () => {
		const image = redSquareOnWhite(8, 2);
		removeBackground(image, { r: 255, g: 255, b: 255 }, 10);
		// Interior of the subject stays opaque; the boundary row is blended.
		expect(alphaAt(image, 4, 4)).toBe(255);
		const edge = alphaAt(image, 2, 2);
		expect(edge).toBeGreaterThan(0);
		expect(edge).toBeLessThan(255);
	});

	it('rgbToHex round-trips and clamps', () => {
		expect(rgbToHex({ r: 255, g: 0, b: 16 })).toBe('#ff0010');
		expect(rgbToHex({ r: -5, g: 300, b: 128.4 })).toBe('#00ff80');
	});
});
