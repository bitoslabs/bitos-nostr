/**
 * Studio export quality preferences (per device).
 *
 * Video exports used to hardcode 30fps / 6 Mbps on both recorder paths, and
 * JPEG stills used 0.9 — creators had no way to trade size for quality. These
 * settings are read at export time and persist across sessions.
 */
import { browser } from '$app/environment';
import { stillMotionOf, type StillMotionId } from '$lib/meme/still-motion';

export const EXPORT_FPS_OPTIONS = [15, 24, 30] as const;
export type ExportFps = (typeof EXPORT_FPS_OPTIONS)[number];

export const EXPORT_QUALITY_OPTIONS = [
	{ id: 'small', label: 'Small', mbps: 3 },
	{ id: 'standard', label: 'Standard', mbps: 6 },
	{ id: 'high', label: 'High', mbps: 10 }
] as const;
export type ExportQualityId = (typeof EXPORT_QUALITY_OPTIONS)[number]['id'];

export const EXPORT_IMAGE_QUALITY_OPTIONS = [
	{ id: 'small', label: 'Small', quality: 0.7 },
	{ id: 'standard', label: 'Standard', quality: 0.9 },
	{ id: 'high', label: 'High', quality: 0.97 }
] as const;
export type ExportImageQualityId = (typeof EXPORT_IMAGE_QUALITY_OPTIONS)[number]['id'];

/** Still-image container. PNG avoids JPEG ringing around caption glyphs. */
export const STILL_FORMAT_OPTIONS = [
	{ id: 'jpeg', label: 'JPEG', hint: 'Smaller file — fine for photos' },
	{ id: 'png', label: 'PNG', hint: 'Crisp text, no JPEG ringing — bigger file' }
] as const;
export type StillFormat = (typeof STILL_FORMAT_OPTIONS)[number]['id'];

export interface ExportSettings {
	fps: ExportFps;
	quality: ExportQualityId;
	imageQuality: ExportImageQualityId;
	/** Still container: JPEG (default) or PNG for crisp burned-in text. */
	stillFormat: StillFormat;
	/** Ken Burns move for still exports (photos exported as video). */
	stillMotion: StillMotionId;
}

export const EXPORT_SETTINGS_KEY = 'bitos:studio:export-settings';
const DEFAULTS: ExportSettings = {
	fps: 30,
	quality: 'standard',
	imageQuality: 'standard',
	stillFormat: 'jpeg',
	stillMotion: 'none'
};

export function parseExportSettings(raw: string | null): ExportSettings {
	if (!raw) return { ...DEFAULTS };
	try {
		const data = JSON.parse(raw) as Partial<ExportSettings>;
		return {
			fps: EXPORT_FPS_OPTIONS.includes(data.fps as ExportFps)
				? (data.fps as ExportFps)
				: DEFAULTS.fps,
			quality: EXPORT_QUALITY_OPTIONS.some((option) => option.id === data.quality)
				? (data.quality as ExportQualityId)
				: DEFAULTS.quality,
			imageQuality: EXPORT_IMAGE_QUALITY_OPTIONS.some((option) => option.id === data.imageQuality)
				? (data.imageQuality as ExportImageQualityId)
				: DEFAULTS.imageQuality,
			stillFormat: STILL_FORMAT_OPTIONS.some((option) => option.id === data.stillFormat)
				? (data.stillFormat as StillFormat)
				: DEFAULTS.stillFormat,
			stillMotion: stillMotionOf(data.stillMotion)
		};
	} catch {
		return { ...DEFAULTS };
	}
}

/** MediaRecorder bitrate for a quality pick. */
export function videoBitsPerSecondFor(quality: ExportQualityId): number {
	return (EXPORT_QUALITY_OPTIONS.find((option) => option.id === quality)?.mbps ?? 6) * 1_000_000;
}

/** Encode parameters for a still export — PNG ignores the JPEG quality. */
export function stillEncode(
	format: StillFormat,
	jpegQuality: number
): { mime: string; ext: string; quality?: number } {
	return format === 'png'
		? { mime: 'image/png', ext: 'png' }
		: { mime: 'image/jpeg', ext: 'jpg', quality: jpegQuality };
}

/** JPEG quality for a still-quality pick. */
export function jpegQualityFor(imageQuality: ExportImageQualityId): number {
	return EXPORT_IMAGE_QUALITY_OPTIONS.find((option) => option.id === imageQuality)?.quality ?? 0.9;
}

class ExportSettingsStore {
	fps = $state<ExportFps>(DEFAULTS.fps);
	quality = $state<ExportQualityId>(DEFAULTS.quality);
	imageQuality = $state<ExportImageQualityId>(DEFAULTS.imageQuality);
	stillFormat = $state<StillFormat>(DEFAULTS.stillFormat);
	stillMotion = $state<StillMotionId>(DEFAULTS.stillMotion);

	constructor() {
		if (!browser) return;
		const saved = parseExportSettings(localStorage.getItem(EXPORT_SETTINGS_KEY));
		this.fps = saved.fps;
		this.quality = saved.quality;
		this.imageQuality = saved.imageQuality;
		this.stillFormat = saved.stillFormat;
		this.stillMotion = saved.stillMotion;
	}

	/** MediaRecorder bitrate for the current quality pick. */
	get videoBitsPerSecond(): number {
		return videoBitsPerSecondFor(this.quality);
	}

	/** JPEG quality for still exports. */
	get jpegQuality(): number {
		return jpegQualityFor(this.imageQuality);
	}

	setFps(fps: ExportFps): void {
		this.fps = fps;
		this.persist();
	}
	setQuality(quality: ExportQualityId): void {
		this.quality = quality;
		this.persist();
	}
	setImageQuality(imageQuality: ExportImageQualityId): void {
		this.imageQuality = imageQuality;
		this.persist();
	}
	setStillFormat(stillFormat: StillFormat): void {
		this.stillFormat = stillFormat;
		this.persist();
	}
	setStillMotion(stillMotion: StillMotionId): void {
		this.stillMotion = stillMotion;
		this.persist();
	}

	private persist(): void {
		if (!browser) return;
		try {
			localStorage.setItem(
				EXPORT_SETTINGS_KEY,
				JSON.stringify({
					fps: this.fps,
					quality: this.quality,
					imageQuality: this.imageQuality,
					stillFormat: this.stillFormat,
					stillMotion: this.stillMotion
				})
			);
		} catch {
			/* storage full or blocked — settings stay in memory */
		}
	}
}

export const exportSettings = new ExportSettingsStore();
