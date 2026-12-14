import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: false }));

import {
	jpegQualityFor,
	parseExportSettings,
	stillEncode,
	videoBitsPerSecondFor
} from './export-settings.svelte';

describe('parseExportSettings', () => {
	it('returns the current defaults for missing or corrupt storage', () => {
		expect(parseExportSettings(null)).toEqual({
			fps: 30,
			quality: 'standard',
			imageQuality: 'standard',
			stillFormat: 'jpeg',
			stillMotion: 'none'
		});
		expect(parseExportSettings('{not json')).toEqual({
			fps: 30,
			quality: 'standard',
			imageQuality: 'standard',
			stillFormat: 'jpeg',
			stillMotion: 'none'
		});
	});

	it('keeps valid saved values', () => {
		expect(
			parseExportSettings(JSON.stringify({ fps: 24, quality: 'high', imageQuality: 'small' }))
		).toEqual({
			fps: 24,
			quality: 'high',
			imageQuality: 'small',
			stillFormat: 'jpeg',
			stillMotion: 'none'
		});
	});

	it('drops unknown values instead of trusting storage', () => {
		expect(
			parseExportSettings(JSON.stringify({ fps: 60, quality: 'ultra', imageQuality: 1080 }))
		).toEqual({
			fps: 30,
			quality: 'standard',
			imageQuality: 'standard',
			stillFormat: 'jpeg',
			stillMotion: 'none'
		});
	});
});

describe('quality mapping', () => {
	it('maps quality picks to recorder bitrates', () => {
		expect(videoBitsPerSecondFor('small')).toBe(3_000_000);
		expect(videoBitsPerSecondFor('standard')).toBe(6_000_000);
		expect(videoBitsPerSecondFor('high')).toBe(10_000_000);
	});

	it('maps image picks to JPEG quality', () => {
		expect(jpegQualityFor('small')).toBe(0.7);
		expect(jpegQualityFor('standard')).toBe(0.9);
		expect(jpegQualityFor('high')).toBe(0.97);
	});
});

describe('stillMotion', () => {
	it('round-trips a real motion and defaults to none', () => {
		expect(parseExportSettings(JSON.stringify({ stillMotion: 'pan-left' })).stillMotion).toBe(
			'pan-left'
		);
		expect(parseExportSettings(JSON.stringify({ stillMotion: 'spin' })).stillMotion).toBe('none');
		expect(parseExportSettings(null).stillMotion).toBe('none');
	});
});

describe('still format', () => {
	it('keeps a valid pick and drops junk', () => {
		expect(parseExportSettings(JSON.stringify({ stillFormat: 'png' })).stillFormat).toBe('png');
		expect(parseExportSettings(JSON.stringify({ stillFormat: 'webp' })).stillFormat).toBe('jpeg');
		expect(parseExportSettings(null).stillFormat).toBe('jpeg');
	});

	it('encodes PNG without a quality argument', () => {
		expect(stillEncode('png', 0.7)).toEqual({ mime: 'image/png', ext: 'png' });
		expect(stillEncode('jpeg', 0.7)).toEqual({ mime: 'image/jpeg', ext: 'jpg', quality: 0.7 });
	});
});
