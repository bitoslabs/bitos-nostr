import { describe, expect, it } from 'vitest';
import { DEFAULT_BAR_OPACITY, makeOverlay } from './schema';
import { captionBarFill, captionOutlineColor } from './caption-visual';

/**
 * One rule, three surfaces (canvas + two DOM stages). These pins are what stops
 * the outline/bar colour from drifting again.
 */
describe('captionOutlineColor', () => {
	it('inverts the text colour when no explicit outline is set', () => {
		expect(captionOutlineColor(makeOverlay({ text: 'x', color: '#ffffff' }))).toBe('#000000');
		expect(captionOutlineColor(makeOverlay({ text: 'x', color: '#fde047' }))).toBe('#ffffff');
		// Case-insensitive on the white check (the model lowercases, but be safe).
		expect(captionOutlineColor({ color: '#FFFFFF' })).toBe('#000000');
	});

	it('honours the creator pick', () => {
		expect(
			captionOutlineColor(makeOverlay({ text: 'x', color: '#ffffff', strokeColor: '#fde047' }))
		).toBe('#fde047');
	});
});

describe('captionBarFill', () => {
	it('inverts with the bar opacity at the default', () => {
		expect(captionBarFill(makeOverlay({ text: 'x', color: '#ffffff' }))).toBe(
			`rgba(0,0,0,${DEFAULT_BAR_OPACITY})`
		);
		expect(captionBarFill(makeOverlay({ text: 'x', color: '#fde047' }))).toBe(
			`rgba(255,255,255,${DEFAULT_BAR_OPACITY})`
		);
	});

	it('uses the explicit colour at the chosen opacity', () => {
		expect(
			captionBarFill(makeOverlay({ text: 'x', bar: true, barColor: '#000000', barOpacity: 0.35 }))
		).toBe('rgba(0,0,0,0.35)');
		expect(
			captionBarFill(makeOverlay({ text: 'x', bar: true, barColor: '#fde047', barOpacity: 1 }))
		).toBe('rgba(253,224,71,1)');
	});
});
