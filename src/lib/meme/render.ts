/**
 * Meme renderer — paints overlays onto a canvas and exports web-ready media.
 *
 * Two export paths:
 *   • image / poster frame → draw media + overlays once, `toBlob('image/jpeg')`
 *   • full video meme → play the source muted while painting every frame onto
 *     a canvas, capture the canvas stream and record it with MediaRecorder
 *     (WebM) — overlays are burned into the pixels, so the published Nostr
 *     event stays a standard NIP-68/71 media note every client can play.
 */
import {
	DEFAULT_LINE_HEIGHT,
	DEFAULT_STROKE_WIDTH,
	overlayVisibleAt,
	type MemeFont,
	type MemeTextOverlay
} from './schema';
import { CAPTION_BAR, captionBarFill, captionOutlineColor } from './caption-visual';
import { imageOverlayVisibleAt, type MemeImageOverlay } from './image-overlay';
import { layerMotionTransform } from './layer-motion';
import { memeLookCss } from './look';
import { fxTransformAt } from './fx';
import { paintFxFrame, type FrameFxWindow } from './fx-track';
import { rateAt, type SpeedWindow } from './speed-track';
import { dipCoverageAt, dissolveCoverageAt } from './video-clips';
import { DEFAULT_KARAOKE_COLOR, karaokeLitCount, karaokePlan } from './karaoke';
import { paintDrawingGroups, type DrawingGroup } from './drawing';

/** Paints an animated layer frame into (x,y) — one scratch canvas per use. */
export type AnimatedLayerPainter = (
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	timeSec: number
) => void;

/** Box an animated painter targets: the landed destination size on the
 *  export canvas, plus the layer's optional normalized source crop. */
export type AnimatedLayerBox = {
	w: number;
	h: number;
	crop?: { x: number; y: number; w: number; h: number };
};

const FONT_STACKS: Record<MemeFont, string> = {
	impact: '"Impact", "Haettenschweiler", "Arial Black", "sans-serif"',
	sans: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
	serif: 'Georgia, "Times New Roman", serif',
	mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
};

export interface RenderOptions {
	/** Editable vector drawing groups painted above image layers, below captions. */
	drawingGroups?: DrawingGroup[];
	/** Raster image layers painted after the media, under the captions. */
	imageLayers?: MemeImageOverlay[];
	/** Cached decoded bitmaps per src — see paintImageOverlays. */
	bitmaps?: Map<string, HTMLImageElement>;
	/**
	 * Animated layer painters per src — when a layer is an animated GIF,
	 * this paints the frame active at export time instead of the static
	 * first frame that `drawImage(img)` would freeze on. Same resolver
	 * signature as paintImageOverlays' `animFor`.
	 */
	animPainters?: (src: string, box: AnimatedLayerBox) => AnimatedLayerPainter | null;
	/** Canvas long-edge cap (px). Defaults to 1080; 0 = keep source size. */
	maxEdge?: number;
	/**
	 * Explicit output canvas size (the "artboard"). When set it replaces the
	 * source-derived sizing — the media cover-fits into it, so a 16:9 clip on
	 * a 9:16 artboard crops to fill. Overlays are normalized, so they land
	 * identically whatever the artboard.
	 */
	target?: { width: number; height: number };
	/** Base-media framing (crop/zoom) — see coverRect. */
	mediaTransform?: MediaTransform;
	/** JPEG quality for image exports. */
	quality?: number;
	/** Still container — PNG keeps burned-in caption glyphs crisp. */
	stillFormat?: 'jpeg' | 'png';
	/** CSS filter chain burned into the MEDIA pixels (captions stay crisp). */
	lookCss?: string;
	/**
	 * Frame-level FX windows (glitch/flash/shake/…) — media-timed like the
	 * zoom track. Painted OVER the base + layers, UNDER the captions, in every
	 * render path. See fx-track.ts (the painters + the CSS preview mirror).
	 */
	fxWindows?: FrameFxWindow[];
	/** The still-image render moment in ms (video paths use media time). */
	fxAtMs?: number;
}

export interface VideoRenderOptions extends RenderOptions {
	onProgress?: (progress: { percent: number; deterministic: boolean }) => void;
	signal?: AbortSignal;
	/** Extra audio tracks to mix into the recorded stream (e.g. the cue mix). */
	extraTracks?: MediaStreamTrack[];
	/** Include the source clip's own audio (default true). */
	sourceAudio?: boolean;
	/** Capture frame rate for the recorded stream (default 30). */
	fps?: number;
	/** Target video bitrate (default 6 Mbps). */
	videoBitsPerSecond?: number;
	/** Source clip volume in the final mix (0–1, default 1). */
	sourceAudioGain?: number;
	/** Export window: play from trimStartSec (default 0). */
	trimStartSec?: number;
	/** Export window: stop at trimEndSec (default = source duration). */
	trimEndSec?: number;
	/**
	 * Expert clip sequence: ordered source windows to concatenate. Takes over
	 * from trimStartSec/trimEndSec — every window plays in order, the recorder
	 * pauses across each seek (no stale frames muxed), and source time stays
	 * the clock for overlays/FX/zooms/ramps.
	 */
	clipWindows?: Array<{
		startSec: number;
		endSec: number;
		freezeSec?: number;
		dipSec?: number;
		dipTo?: 'black' | 'white';
		dissolveSec?: number;
	}>;
	/** Playback rate for the export pass (0.5–2; audio pitch follows). */
	playbackRate?: number;
	/**
	 * Speed-ramp windows riding ON TOP of the base playbackRate — the loop
	 * drives `source.playbackRate = rateAt(windows, mediaMs) × base` every
	 * frame. Real-time playback supports dynamic rates, and everything else
	 * (zooms/FX/captions) keys off media time, so the whole scene stays in
	 * sync under the curve. See speed-track.ts.
	 */
	speedWindows?: SpeedWindow[];
	/**
	 * Time-varying framing (punch-in zoom track): given the CURRENT media
	 * time in ms, returns the transform to paint this frame with. Takes
	 * precedence over the static `mediaTransform` — pass a composed callback
	 * like `(ms) => composeZoomWithFraming(base, zoomTransformAt(windows, ms))`.
	 * Kept as a callback (not window data) so render.ts stays decoupled from
	 * the zoom-track module (which already imports render for MediaTransform).
	 */
	mediaTransformAt?: (mediaTimeMs: number) => MediaTransform;
}

function fontFor(overlay: MemeTextOverlay, px: number): string {
	return `${overlay.caps ? '' : ''}700 ${Math.round(px)}px ${FONT_STACKS[overlay.font]}`;
}

/**
 * Greedy word-wrap. `measure` returns the line width so the layout engine is
 * testable without a canvas (the browser passes `ctx.measureText`).
 */
export function wrapLines(
	text: string,
	measure: (line: string) => number,
	maxWidth: number
): string[] {
	const out: string[] = [];
	if (!text.trim()) return out;
	for (const paragraph of text.split('\n')) {
		const words = paragraph.split(/\s+/).filter(Boolean);
		if (!words.length) {
			out.push('');
			continue;
		}
		let line = words[0];
		for (let i = 1; i < words.length; i++) {
			const candidate = `${line} ${words[i]}`;
			if (measure(candidate) <= maxWidth || line === words[i]) {
				line = candidate;
			} else {
				out.push(line);
				line = words[i];
			}
		}
		out.push(line);
	}
	return out;
}

/** Uppercase transform applied inside the renderer (source text is untouched). */
export function displayText(overlay: MemeTextOverlay): string {
	return overlay.caps ? overlay.text.toUpperCase() : overlay.text;
}

function roundRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number
) {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
}

/** Canvas size for a source, honoring the long-edge cap and even dimensions. */
export function targetSize(
	source: { width: number; height: number },
	maxEdge = 1080
): { width: number; height: number } {
	let { width, height } = source;
	if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
		return { width: 1080, height: 1920 };
	}
	const longest = Math.max(width, height);
	if (maxEdge > 0 && longest > maxEdge) {
		const scale = maxEdge / longest;
		width = Math.round(width * scale);
		height = Math.round(height * scale);
	}
	// Even dimensions keep hardware encoders happy.
	return { width: Math.max(2, width - (width % 2)), height: Math.max(2, height - (height % 2)) };
}

/** Paint one overlay (wrapped, outlined, optional contrast bar, FX). Exported for tests. */
export function paintOverlay(
	ctx: CanvasRenderingContext2D,
	overlay: MemeTextOverlay,
	canvas: { width: number; height: number },
	options: { referenceHeight?: number; atMs?: number } = {}
): void {
	const text = displayText(overlay);
	if (!text.trim()) return;
	const fx = fxTransformAt(overlay, options.atMs);
	if (fx.alpha <= 0) return;
	const referenceHeight = options.referenceHeight ?? canvas.height;
	const px = Math.max(10, overlay.size * referenceHeight);
	ctx.save();
	if (fx.scale !== 1 || fx.rotate !== 0 || fx.dx !== 0 || fx.dy !== 0) {
		const cx = overlay.x * canvas.width + fx.dx * canvas.width;
		const cy = overlay.y * canvas.height + fx.dy * canvas.height;
		ctx.translate(cx, cy);
		if (fx.rotate) ctx.rotate(fx.rotate);
		if (fx.scale !== 1) ctx.scale(fx.scale, fx.scale);
		ctx.translate(-overlay.x * canvas.width, -overlay.y * canvas.height);
	}
	if (fx.alpha < 1) ctx.globalAlpha = Math.max(0, Math.min(1, fx.alpha));
	ctx.font = fontFor(overlay, px);
	// `x` is the anchor, exactly like canvas textAlign: centre, left edge, or
	// right edge of every line. Everything that measures a line box (the bar,
	// the stroke call) derives from this same anchor.
	const align = overlay.align ?? 'center';
	ctx.textAlign = align;
	ctx.textBaseline = 'middle';
	const maxWidth = canvas.width * 0.94;
	const lines = wrapLines(text, (line) => ctx.measureText(line).width, maxWidth);
	const lineHeight = px * (overlay.lineHeight ?? DEFAULT_LINE_HEIGHT);
	const centerX = overlay.x * canvas.width;
	/** Block anchor for a measured line: left edge, centre, or right edge. */
	const anchorX = (width: number) =>
		align === 'left' ? centerX : align === 'right' ? centerX - width : centerX - width / 2;
	// Static rotation + mirror, about the same (x, y) anchor the DOM stage
	// transforms around, so preview and export agree. Mirroring is applied
	// after rotation so "tilted and backwards" reads as one move.
	const staticRotation = ((overlay.rotation ?? 0) * Math.PI) / 180;
	const flipX = overlay.flipH ? -1 : 1;
	const flipY = overlay.flipV ? -1 : 1;
	if (staticRotation || flipX !== 1 || flipY !== 1) {
		const centerY = overlay.y * canvas.height;
		ctx.translate(centerX, centerY);
		if (staticRotation) ctx.rotate(staticRotation);
		if (flipX !== 1 || flipY !== 1) ctx.scale(flipX, flipY);
		ctx.translate(-centerX, -centerY);
	}
	let top = overlay.y * canvas.height - (lines.length - 1) * (lineHeight / 2);
	// Scale down a hair when the wrapped block overflows the canvas.
	const blockHeight = lines.length * lineHeight;
	if (blockHeight > canvas.height * 0.96) {
		const shrink = (canvas.height * 0.9) / blockHeight;
		ctx.font = fontFor(overlay, px * shrink);
		const resizedLines = wrapLines(text, (line) => ctx.measureText(line).width, maxWidth);
		lines.length = 0;
		lines.push(...resizedLines);
		top = canvas.height / 2 - (lines.length * lineHeight * shrink) / 2;
	}
	// Karaoke: words flip to the highlight colour as the window elapses. The
	// plan runs on the DISPLAY text (so `caps` counts the words that are drawn)
	// and needs a real window — an untimed caption keeps painting as a block.
	const karaokeColor = overlay.karaokeColor ?? DEFAULT_KARAOKE_COLOR;
	const karaoke =
		overlay.karaoke && options.atMs !== undefined
			? karaokePlan(text, overlay.startMs, overlay.endMs)
			: null;
	const litThrough = karaoke?.length ? karaokeLitCount(karaoke, options.atMs!) : 0;
	/** Words already drawn above the current line — karaoke's running index. */
	let wordCursor = 0;
	for (let i = 0; i < lines.length; i++) {
		const y = top + i * lineHeight;
		const line = lines[i];
		if (!line) continue;
		const lineWords = line.split(/\s+/).filter(Boolean);
		if (overlay.bar) {
			const metrics = ctx.measureText(line);
			const padX = px * CAPTION_BAR.padX;
			const padY = px * CAPTION_BAR.padY;
			// Bar colour: the creator's pick, else auto (dark pill for white
			// text, light pill for colour) at the creator's opacity.
			ctx.save();
			ctx.fillStyle = captionBarFill(overlay);
			const barTop = y - lineHeight / 2 - padY / 2;
			const barHeight = lineHeight * 0.92 + padY;
			if (overlay.barFull) {
				// Full-width subtitle bar: the same height, spanning the frame.
				roundRect(ctx, 0, barTop, canvas.width, barHeight, 0);
			} else {
				roundRect(
					ctx,
					anchorX(metrics.width) - padX,
					barTop,
					metrics.width + padX * 2,
					barHeight,
					px * CAPTION_BAR.radius
				);
			}
			ctx.fill();
			ctx.restore();
		}
		if (overlay.stroke) {
			ctx.lineWidth = Math.max(2, px * (overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH));
			ctx.strokeStyle = captionOutlineColor(overlay);
			ctx.lineJoin = 'round';
			ctx.miterLimit = 2;
			ctx.strokeText(line, centerX, y);
		}
		if (litThrough && lineWords.length) {
			// Per-word fill: word N starts where the prefix of the whole line
			// ends, so the glyph positions match one `fillText(line)` exactly and
			// the outline drawn above still lines up.
			ctx.textAlign = 'left';
			let x = anchorX(ctx.measureText(line).width);
			for (let w = 0; w < lineWords.length; w++) {
				const word = lineWords[w]!;
				ctx.fillStyle = wordCursor + w < litThrough ? karaokeColor : overlay.color;
				ctx.fillText(word, x, y);
				x += ctx.measureText(`${word} `).width;
			}
			ctx.textAlign = align;
		} else {
			ctx.fillStyle = overlay.color;
			ctx.fillText(line, centerX, y);
		}
		wordCursor += lineWords.length;
	}
	ctx.restore();
}

/** Paint every visible overlay at media time `atMs` (undefined = all). */
export function paintAll(
	ctx: CanvasRenderingContext2D,
	overlays: MemeTextOverlay[],
	canvas: { width: number; height: number },
	atMs?: number
): void {
	for (const overlay of overlays) {
		if (atMs !== undefined && !overlayVisibleAt(overlay, atMs)) continue;
		paintOverlay(ctx, overlay, canvas, { atMs });
	}
}

/**
 * Paint image layers (media-timed). Callers pass a cached bitmap per src —
 * the renderer never fetches, so export stays deterministic + offline-safe.
 */
export function paintImageOverlays(
	ctx: CanvasRenderingContext2D,
	layers: MemeImageOverlay[],
	bitmapFor: (src: string) => CanvasImageSource | null,
	canvas: { width: number; height: number },
	atMs?: number,
	animFor?: (src: string, box: AnimatedLayerBox) => AnimatedLayerPainter | null
): void {
	for (const layer of layers) {
		if (atMs !== undefined && !imageOverlayVisibleAt(layer, atMs)) continue;
		const h = layer.size * canvas.height;
		const w = h * (layer.aspect || 1);
		const x = layer.x * canvas.width - w / 2;
		const y = layer.y * canvas.height - h / 2;
		// Mirrors the studio's CSS exactly — WYSIWYG by construction.
		const rad = ((layer.rotate ?? 0) * Math.PI) / 180;
		const flipX = layer.flipH ? -1 : 1;
		const flipY = layer.flipV ? -1 : 1;
		const alpha = layer.opacity ?? 1;
		const look = layer.lookId && layer.lookId !== 'none' ? memeLookCss(layer.lookId) : '';
		// Ambient motion (layer-motion.ts): phase derives from media time so
		// preview and export share ONE clock — WYSIWYG by construction.
		const motion =
			atMs !== undefined
				? layerMotionTransform(layer.motionId ?? 'none', atMs, layer.startMs)
				: null;
		const transformed = rad !== 0 || flipX < 0 || flipY < 0 || motion !== null;
		if (transformed || alpha < 1 || look) {
			ctx.save();
			if (alpha < 1) ctx.globalAlpha = alpha;
			if (look) ctx.filter = look;
			if (transformed) {
				ctx.translate(x + w / 2, y + h / 2);
				if (motion) {
					ctx.translate(motion.dxNorm * w, motion.dyNorm * h);
					ctx.rotate((motion.rotateDeg * Math.PI) / 180);
					if (motion.scale !== 1) ctx.scale(motion.scale, motion.scale);
				}
				ctx.rotate(rad);
				ctx.scale(flipX, flipY);
				ctx.translate(-(x + w / 2), -(y + h / 2));
			}
		}
		let painted = false;
		if (atMs !== undefined && animFor) {
			const painter = animFor(layer.src, { w, h, crop: layer.crop });
			if (painter) {
				painter(ctx, x, y, atMs / 1000);
				painted = true;
			}
		}
		if (!painted) {
			const bitmap = bitmapFor(layer.src);
			if (bitmap) {
				const src = cropSourceRect(bitmap, layer.crop);
				if (src) ctx.drawImage(bitmap, src.sx, src.sy, src.sw, src.sh, x, y, w, h);
				else ctx.drawImage(bitmap, x, y, w, h);
			}
		}
		if (transformed || alpha < 1 || look) ctx.restore();
	}
}

/** Source-pixel window for a normalized crop on a bitmap (null = whole). */
function cropSourceRect(
	bitmap: CanvasImageSource,
	crop?: { x: number; y: number; w: number; h: number }
): { sx: number; sy: number; sw: number; sh: number } | null {
	if (!crop) return null;
	// Union-loose read: bitmaps are HTMLImageElement (naturalWidth) or
	// canvas/bitmap types (width); VideoFrame reports displayWidth instead,
	// which layer srcs never produce — fall through to "no crop" there.
	const b = bitmap as {
		naturalWidth?: number;
		naturalHeight?: number;
		width?: number;
		height?: number;
	};
	const bw = b.naturalWidth ?? b.width ?? 0;
	const bh = b.naturalHeight ?? b.height ?? 0;
	if (!bw || !bh) return null;
	const sx = crop.x * bw;
	const sy = crop.y * bh;
	const sw = Math.max(2, crop.w * bw);
	const sh = Math.max(2, crop.h * bh);
	return { sx, sy, sw, sh };
}

function mediaSize(el: HTMLImageElement | HTMLVideoElement): { width: number; height: number } {
	if (el instanceof HTMLVideoElement) {
		return { width: el.videoWidth, height: el.videoHeight };
	}
	return { width: el.naturalWidth, height: el.naturalHeight };
}

/** Base-media framing: zoom multiplier + pan, each axis −1…1 of the
 *  cover-fit overflow (0 = centered). Rides RenderOptions/drafts; layers and
 *  captions stay fixed to the artboard — only the media moves. */
export interface MediaTransform {
	scale: number;
	x: number;
	y: number;
}

/** Cover-fit rectangle for a source in a target box, with optional zoom/pan.
 *  Pure math — the preview (CSS transform), every export path and the GIF
 *  painter all derive from it, so framing is WYSIWYG everywhere by
 *  construction. Exported for tests. */
export function coverRect(
	sourceW: number,
	sourceH: number,
	canvasW: number,
	canvasH: number,
	transform?: MediaTransform
): { x: number; y: number; w: number; h: number } {
	const scale = Math.max(canvasW / (sourceW || 1), canvasH / (sourceH || 1));
	const zoom = clampNum(transform?.scale ?? 1, 1, 4);
	const w = (sourceW || canvasW) * scale * zoom;
	const h = (sourceH || canvasH) * scale * zoom;
	// Pan travels within the overflow past the canvas edges; at zoom 1 the
	// overflow can be zero on one axis, so that axis just stays centered.
	const maxX = Math.max(0, (w - canvasW) / 2);
	const maxY = Math.max(0, (h - canvasH) / 2);
	const dx = clampNum(transform?.x ?? 0, -1, 1) * maxX;
	const dy = clampNum(transform?.y ?? 0, -1, 1) * maxY;
	return { x: (canvasW - w) / 2 + dx, y: (canvasH - h) / 2 + dy, w, h };
}

function drawCover(
	ctx: CanvasRenderingContext2D,
	el: HTMLImageElement | HTMLVideoElement,
	canvas: HTMLCanvasElement,
	lookCss?: string,
	transform?: MediaTransform
): void {
	// Look filter (if any) applies to the media draw only — set right before
	// drawImage and never around the caption paint pass.
	if (lookCss && lookCss !== 'none') ctx.filter = lookCss;
	// Cover-fit the source into the target box (meme canvases match the media
	// aspect already; cover just guards odd sizes), then apply framing.
	const { width: sw, height: sh } = mediaSize(el);
	const rect = coverRect(sw, sh, canvas.width, canvas.height, transform);
	ctx.drawImage(el, rect.x, rect.y, rect.w, rect.h);
	ctx.filter = 'none';
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function clampNum(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

// ---- export audio graph -----------------------------------------------------
// One AudioContext per page, reused across exports: a MediaElementSource can
// only be created ONCE per element (a second call throws), and closing the
// context would strand the element's audio routing. Destinations are created
// per export and disconnected after.
//
// Routing the element through WebAudio takes its audio AWAY from the default
// output — a monitor branch (element → gain → destination) hands it back so
// the stage preview's sound toggle keeps working between exports. The gain
// ducks to 0 only while an export records (speakers quiet, graph full).
let exportCtx: AudioContext | null = null;
const elementRoutes = new WeakMap<
	HTMLMediaElement,
	{ node: MediaElementAudioSourceNode; monitor: GainNode }
>();

function exportAudioGraph(): [AudioContext, MediaStreamAudioDestinationNode] {
	if (!exportCtx) exportCtx = new AudioContext();
	void exportCtx.resume().catch(() => undefined);
	return [exportCtx, exportCtx.createMediaStreamDestination()];
}

/** The element's audio route — cached because a second createMediaElementSource
 *  on the same element throws InvalidStateError. */
function elementAudioNode(
	ctx: AudioContext,
	el: HTMLMediaElement
): { node: MediaElementAudioSourceNode; monitor: GainNode } {
	let route = elementRoutes.get(el);
	if (!route) {
		const node = ctx.createMediaElementSource(el);
		const monitor = ctx.createGain();
		node.connect(monitor).connect(ctx.destination);
		route = { node, monitor };
		elementRoutes.set(el, route);
	}
	return route;
}

/** Export an image meme (or a single video frame poster) as a JPEG blob. */
export async function renderImageMeme(
	media: HTMLImageElement | HTMLVideoElement,
	overlays: MemeTextOverlay[],
	options: RenderOptions = {}
): Promise<Blob> {
	const size = options.target ?? targetSize(mediaSize(media), options.maxEdge ?? 1080);
	const canvas = makeCanvas(size.width, size.height);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas is not available in this browser');
	drawCover(ctx, media, canvas, options.lookCss, options.mediaTransform);
	if (options.fxWindows?.length) paintFxFrame(ctx, options.fxWindows, options.fxAtMs ?? 0, canvas);
	if (options.imageLayers?.length) {
		paintImageOverlays(
			ctx,
			options.imageLayers,
			(src) => options.bitmaps?.get(src) ?? null,
			canvas
		);
	}
	if (options.drawingGroups?.length) paintDrawingGroups(ctx, options.drawingGroups, canvas);
	paintAll(ctx, overlays, canvas);
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(
			resolve,
			options.stillFormat === 'png' ? 'image/png' : 'image/jpeg',
			options.stillFormat === 'png' ? undefined : (options.quality ?? 0.9)
		)
	);
	if (!blob) throw new Error('Could not encode the meme image');
	return blob;
}

function pickVideoMimeType(): string {
	const candidates = [
		'video/webm;codecs=vp9,opus',
		'video/webm;codecs=vp8,opus',
		'video/webm',
		'video/mp4'
	];
	for (const type of candidates) {
		if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
	}
	return '';
}

/**
 * Does this browser let us PUSH frames into a canvas capture stream?
 * `captureStream(0)` + `track.requestFrame()` makes the recorder take exactly
 * the frames we paint — the only way a held frame (freeze) survives, because
 * timed capture skips frames whose pixels did not change.
 */
export function supportsManualFrames(): boolean {
	if (typeof HTMLCanvasElement === 'undefined') return false;
	if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false;
	try {
		const probe = document.createElement('canvas');
		probe.width = 1;
		probe.height = 1;
		const stream = probe.captureStream(0);
		const track = stream.getVideoTracks()[0] as
			(MediaStreamTrack & { requestFrame?: () => void }) | undefined;
		const supported = typeof track?.requestFrame === 'function';
		stream.getTracks().forEach((item) => item.stop());
		return supported;
	} catch {
		return false;
	}
}

export function canRenderVideoMeme(): boolean {
	return (
		typeof MediaRecorder !== 'undefined' &&
		typeof HTMLCanvasElement !== 'undefined' &&
		typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
		!!pickVideoMimeType()
	);
}

/**
 * Grab a single composed frame (media + look + image layers + captions at
 * that timestamp) as a JPEG blob — the poster-frame picker's source. Seeks a
 * detached copy of the video so the stage preview never stutters.
 */
export async function grabVideoFrame(
	source: HTMLVideoElement,
	timeSec: number,
	options: { lookCss?: string; overlays?: MemeTextOverlay[] } = {}
): Promise<Blob> {
	const scrub = document.createElement('video');
	scrub.src = source.currentSrc || source.src;
	scrub.muted = true;
	scrub.playsInline = true;
	scrub.preload = 'auto';
	// Wait for the copy to know its duration before seeking (metadata-only
	// loads resolve before duration exists, and seeks get dropped).
	await new Promise<void>((resolve, reject) => {
		scrub.onloadedmetadata = () => resolve();
		scrub.onerror = () => reject(new Error('Could not read the video for frame grab'));
		setTimeout(() => reject(new Error('Frame grab timed out')), 8000);
	});
	scrub.currentTime = Math.max(0, Math.min(timeSec, (scrub.duration || timeSec) - 0.05));
	await new Promise<void>((resolve, reject) => {
		scrub.onseeked = () => resolve();
		scrub.onerror = () => reject(new Error('Could not seek the video for frame grab'));
		setTimeout(() => reject(new Error('Frame seek timed out')), 8000);
	});
	const size = targetSize({ width: scrub.videoWidth, height: scrub.videoHeight }, 720);
	const canvas = makeCanvas(size.width, size.height);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas is not available in this browser');
	if (options.lookCss && options.lookCss !== 'none') ctx.filter = options.lookCss;
	ctx.drawImage(scrub, 0, 0, canvas.width, canvas.height);
	ctx.filter = 'none';
	paintAll(ctx, options.overlays ?? [], canvas, timeSec * 1000);
	return new Promise<Blob>((resolve, reject) => {
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error('Frame encode failed'))),
			'image/jpeg',
			0.85
		);
	});
}

/** Source windows a clip-sequence export can actually play (ordered, clamped
 *  to the media length, slivers dropped). */
export function sequenceWindows(
	windows: VideoRenderOptions['clipWindows'],
	durationSec: number
): VideoRenderOptions['clipWindows'] | null {
	if (!windows?.length) return null;
	const limit = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : Infinity;
	const out = [];
	for (const win of windows) {
		const startSec = Math.max(0, Math.min(win.startSec, limit));
		const endSec = Math.min(win.endSec, limit);
		if (endSec - startSec < 0.05) continue;
		// The hold and the transition must survive sanitizing — dropping the hold
		// here made a frozen clip export at its plain window length (silently 2s
		// short), and the same shape carries the dip.
		const freezeSec =
			Number.isFinite(win.freezeSec) && (win.freezeSec ?? 0) > 0 ? win.freezeSec : undefined;
		const dipSec =
			Number.isFinite(win.dipSec) && (win.dipSec ?? 0) > 0
				? Math.min(win.dipSec!, endSec - startSec)
				: undefined;
		const dissolveSec =
			Number.isFinite(win.dissolveSec) && (win.dissolveSec ?? 0) > 0
				? Math.min(win.dissolveSec!, endSec - startSec)
				: undefined;
		out.push({
			startSec,
			endSec,
			...(freezeSec ? { freezeSec } : {}),
			...(dipSec
				? { dipSec, dipTo: win.dipTo === 'white' ? ('white' as const) : ('black' as const) }
				: {}),
			...(dissolveSec ? { dissolveSec } : {})
		});
	}
	return out.length ? out : null;
}

/** Resolve once the element has a decoded frame at `sec` (or the seek budget
 *  runs out — a stalled seek must not wedge the export). */
function seekMedia(source: HTMLVideoElement, sec: number): Promise<void> {
	if (Math.abs(source.currentTime - sec) < 0.02) return Promise.resolve();
	return new Promise<void>((resolve) => {
		let settled = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			source.removeEventListener('seeked', finish);
			clearTimeout(timer);
			resolve();
		};
		const timer = setTimeout(finish, 800);
		source.addEventListener('seeked', finish);
		source.currentTime = sec;
	});
}

/** Play until the media clock reaches `endSec`. rAF (not `timeupdate`) so the
 *  cut lands within a frame instead of overshooting by up to 250 ms; the
 *  wall-clock deadline covers background renderers that throttle rAF. */
function playUntil(source: HTMLVideoElement, endSec: number, signal?: AbortSignal): Promise<void> {
	return new Promise<void>((resolve) => {
		let settled = false;
		let raf = 0;
		const finish = () => {
			if (settled) return;
			settled = true;
			cancelAnimationFrame(raf);
			clearTimeout(fallback);
			source.removeEventListener('ended', finish);
			signal?.removeEventListener('abort', finish);
			source.pause();
			resolve();
		};
		source.addEventListener('ended', finish);
		signal?.addEventListener('abort', finish);
		const remainingSec = Math.max(0, endSec - source.currentTime);
		const fallback = setTimeout(finish, Math.min(remainingSec * 4000 + 4000, 120_000));
		const tick = () => {
			if (settled) return;
			if (source.currentTime >= endSec - 0.04 || source.ended) {
				finish();
				return;
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
	});
}

/**
 * Replay `windows` back to back, pausing the recorder while the element seeks
 * so the file holds only the frames the creator kept. A window may also carry
 * `freezeSec`: its LAST frame is held for that long before the next window —
 * the element pauses (so the mix goes silent) while the paint loop keeps
 * pushing identical frames, which is what makes the hold real in the file.
 */
async function playClipSequence(
	windows: VideoRenderOptions['clipWindows'] & {},
	source: HTMLVideoElement,
	recorder: MediaRecorder,
	signal: AbortSignal | undefined,
	onStep: (index: number, doneSec: number) => void,
	paintFrame: () => void,
	/** Cross-dissolve support: a second element plays the OUTGOING clip's tail
	 *  underneath while the incoming window fades over it. `begin` tells the
	 *  paint loop to composite; `end` puts it back to a plain frame. */
	dissolve?: {
		tail: HTMLVideoElement;
		begin: (startSec: number, durSec: number) => void;
		end: () => void;
	}
): Promise<void> {
	let doneSec = 0;
	for (let i = 0; i < windows.length; i++) {
		if (signal?.aborted) break;
		const win = windows[i]!;
		if (i > 0) {
			if (recorder.state === 'recording') recorder.pause();
			source.pause();
			await seekMedia(source, win.startSec);
			if (signal?.aborted) break;
			// Prime the outgoing tail while the recorder is still paused, so the
			// dissolve starts on the boundary frame instead of after a seek.
			const prev = windows[i - 1]!;
			const dissolveSec = win.dissolveSec ?? 0;
			if (dissolve && dissolveSec > 0) {
				dissolve.tail.pause();
				await seekMedia(dissolve.tail, Math.max(prev.startSec, prev.endSec - dissolveSec));
				void dissolve.tail.play().catch(() => undefined);
				dissolve.begin(win.startSec, dissolveSec);
			}
			// Draw the post-seek frame BEFORE resuming, otherwise the recorder
			// can mux a frame from the previous window into the new one.
			paintFrame();
			if (recorder.state === 'paused') recorder.resume();
		} else {
			source.currentTime = win.startSec;
			await seekMedia(source, win.startSec);
			if (signal?.aborted) break;
		}
		onStep(i, doneSec);
		await source.play().catch(() => undefined);
		await playUntil(source, win.endSec, signal);
		doneSec += Math.max(0, win.endSec - win.startSec);
		if (dissolve && (win.dissolveSec ?? 0) > 0) {
			dissolve.end();
			dissolve.tail.pause();
		}
		const freezeSec = win.freezeSec ?? 0;
		if (freezeSec > 0 && !signal?.aborted) {
			// Hold the frame: pause playback and keep painting so the recorder
			// receives frames for the whole hold. Timers, NOT rAF — a throttled
			// or background tab never fires rAF, which wedged the export at the
			// hold forever (stuck at 34% on a phone-sized viewport).
			source.pause();
			const holdMs = freezeSec * 1000;
			const holdStart = performance.now();
			// Race rAF against a timer: visible tabs get smooth 60fps painting,
			// throttled/background tabs still advance (a bare rAF promise never
			// resolves there, which is what wedged the export).
			const rafTick = () =>
				new Promise<void>((resolve) => {
					let done = false;
					const settle = () => {
						if (done) return;
						done = true;
						resolve();
					};
					requestAnimationFrame(settle);
					setTimeout(settle, 40);
				});
			while (!signal?.aborted) {
				paintFrame();
				if (performance.now() - holdStart >= holdMs) break;
				await rafTick();
			}
			doneSec += freezeSec;
		}
	}
	source.pause();
	if (recorder.state === 'paused') recorder.resume();
}

/**
 * Export a video meme: replays the (muted) source while painting overlays per
 * frame onto a canvas, records the captured stream to a WebM/MP4 blob.
 * Real-time by design — overlay timing windows stay frame-accurate.
 *
 * With `clipWindows` it replays an ordered clip sequence instead of one trim
 * window (expert timeline): each window plays in turn and the recorder pauses
 * across the seek, so a split/delete/reorder really shows up in the file.
 */
export async function renderVideoMeme(
	source: HTMLVideoElement,
	overlays: MemeTextOverlay[],
	options: VideoRenderOptions = {}
): Promise<{ blob: Blob; mimeType: string }> {
	if (!canRenderVideoMeme()) {
		throw new Error('This browser cannot export video memes — try Chrome or Edge');
	}
	const size = options.target
		? targetSize(options.target, 0)
		: targetSize({ width: source.videoWidth, height: source.videoHeight }, options.maxEdge ?? 1080);
	const canvas = makeCanvas(size.width, size.height);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas is not available in this browser');
	const mimeType = pickVideoMimeType();
	// Unmute the element before touching its audio: both muted and volume=0
	// silence element-captured audio in Chromium, and the studio stage runs
	// muted by default — which used to strip the clip's own sound from every
	// export. Speakers stay quiet because the element's audio is REROUTED
	// through the WebAudio graph below (MediaElementSource takes the element's
	// output away from the default output).
	const wasMuted = source.muted;
	const wasVolume = source.volume;
	source.muted = false;
	source.volume = 1;
	// Manual frame pushing when the browser supports it: repainting identical
	// pixels still submits a frame, so a freeze hold is really in the file and a
	// throttled tab produces fewer (identical) frames instead of no hold at all.
	const manualFrames = supportsManualFrames();
	const stream = canvas.captureStream(manualFrames ? 0 : (options.fps ?? 30));
	const frameTrack = manualFrames
		? (stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined)
		: undefined;
	const pumpFrame = () => {
		try {
			frameTrack?.requestFrame?.();
		} catch {
			/* stream already ended — nothing to push */
		}
	};
	// Assemble the ENTIRE audio plan BEFORE constructing the recorder — tracks
	// added to a stream after `new MediaRecorder(stream)` are never recorded
	// (the cue-meme "sound missing from the export" bug).
	const extra = options.extraTracks ?? [];
	let mixDest: MediaStreamAudioDestinationNode | null = null;
	let monitor: GainNode | null = null;
	let audioTracks: MediaStreamTrack[] = [];
	/** Dissolve audio crossfade: the tail joins the same mix at gain 0. */
	let audioCtx: AudioContext | null = null;
	let primaryGain: GainNode | null = null;
	let tailGain: GainNode | null = null;
	if (options.sourceAudio === false && !extra.length) {
		// nothing audible — pure video export
	} else {
		try {
			const [ctx, dest] = exportAudioGraph();
			mixDest = dest;
			audioCtx = ctx;
			if (options.sourceAudio !== false) {
				// element → graph (cached route: a second createMediaElementSource
				// on the same element throws, so the first node is reused forever)
				const route = elementAudioNode(ctx, source);
				const gain = ctx.createGain();
				gain.gain.value = Math.max(0, Math.min(1, options.sourceAudioGain ?? 1));
				route.node.connect(gain);
				gain.connect(dest);
				monitor = route.monitor;
				primaryGain = gain;
			}
			for (const track of extra) {
				if (track.readyState === 'ended') continue;
				ctx.createMediaStreamSource(new MediaStream([track])).connect(dest);
			}
			audioTracks = dest.stream.getAudioTracks();
		} catch {
			/* WebAudio unavailable — fall back to appending the raw tracks */
			mixDest?.disconnect();
			mixDest = null;
			if (options.sourceAudio !== false) {
				const captureSource = (source as HTMLVideoElement & { captureStream?: () => MediaStream })
					.captureStream;
				if (captureSource) {
					try {
						audioTracks.push(...captureSource.call(source).getAudioTracks());
					} catch {
						/* silent source — continue without it */
					}
				}
			}
			audioTracks.push(...extra);
		}
	}
	for (const track of audioTracks) {
		try {
			stream.addTrack(track);
		} catch {
			/* track already ended — export continues without it */
		}
	}
	const recorder = new MediaRecorder(stream, {
		mimeType,
		videoBitsPerSecond: options.videoBitsPerSecond ?? 6_000_000
	});
	const chunks: Blob[] = [];
	recorder.ondataavailable = (e) => {
		if (e.data.size) chunks.push(e.data);
	};
	const done = new Promise<void>((resolve, reject) => {
		recorder.onstop = () => resolve();
		recorder.onerror = () => reject(new Error('Recording the meme failed'));
	});

	// (Mute/volume were already ducked above, before stream capture.)
	const rate = clampNum(options.playbackRate ?? 1, 0.5, 2);
	const ramps = options.speedWindows?.length ? options.speedWindows : null;
	source.playbackRate = ramps
		? clampNum(rate * rateAt(ramps, source.currentTime * 1000), 0.5, 2)
		: rate;
	// Expert clip sequence takes over from the single trim window.
	const sequence = sequenceWindows(options.clipWindows, source.duration);
	const startSec = sequence ? sequence[0]!.startSec : Math.max(0, options.trimStartSec ?? 0);
	const endSec = sequence
		? Infinity
		: options.trimEndSec !== undefined && Number.isFinite(options.trimEndSec)
			? Math.min(options.trimEndSec, Number.isFinite(source.duration) ? source.duration : Infinity)
			: Infinity;
	const sequenceTotalSec = sequence
		? sequence.reduce((total, win) => total + (win.endSec - win.startSec) + (win.freezeSec ?? 0), 0)
		: 0;
	/** Clip index + finished seconds — progress readout for the sequence path. */
	let seqIndex = 0;
	let seqDoneSec = 0;
	// Duck the speaker monitor while the pass runs (graph audio unaffected).
	if (monitor) monitor.gain.value = 0;
	// Cross-dissolve: one hidden clone plays the OUTGOING clip's tail while the
	// incoming window fades in over it. A clone (not an ImageBitmap cache) so the
	// tail keeps its motion; it is muted, so audio still cuts at the boundary.
	const needsTail = !!sequence?.some((win) => (win.dissolveSec ?? 0) > 0);
	const tail: HTMLVideoElement | null = needsTail
		? (source.cloneNode(false) as HTMLVideoElement)
		: null;
	if (tail) {
		tail.muted = true;
		tail.playsInline = true;
		tail.src = source.currentSrc || source.src;
		// Detached elements can stop decoding — park it off-screen instead.
		tail.style.cssText =
			'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
		document.body.appendChild(tail);
		tail.load();
		if (audioCtx && mixDest) {
			try {
				// `muted` would silence the graph output too, so unmute and rely on
				// the gain (0) plus a ducked monitor for silence until the ramp.
				tail.muted = false;
				const route = elementAudioNode(audioCtx, tail);
				route.monitor.gain.value = 0;
				const gain = audioCtx.createGain();
				gain.gain.value = 0;
				route.node.connect(gain);
				gain.connect(mixDest);
				tailGain = gain;
			} catch {
				/* picture-only dissolve if the tail cannot be routed */
			}
		}
	}
	/** Set while a dissolve runs: the incoming window's start + duration. */
	let dissolveCue: { startSec: number; durSec: number } | null = null;

	const restore = () => {
		source.muted = wasMuted;
		source.volume = wasVolume;
		source.playbackRate = 1;
		if (monitor) monitor.gain.value = 1; // preview sound works again
		if (tail) {
			tail.pause();
			tail.removeAttribute('src');
			tail.load();
			tail.remove();
			elementRoutes.delete(tail);
			tailGain?.disconnect();
			tailGain = null;
		}
		if (primaryGain)
			primaryGain.gain.value = Math.max(0, Math.min(1, options.sourceAudioGain ?? 1));
	};
	const drawFrame = () => {
		// Speed ramps: re-apply the rate every frame (clamped to the same
		// 0.5–2 span the base rate uses). Media-timed windows + media-time
		// paint inputs stay in sync with zero extra bookkeeping.
		if (ramps) {
			const next = clampNum(rate * rateAt(ramps, source.currentTime * 1000), 0.5, 2);
			if (Math.abs(source.playbackRate - next) > 0.001) source.playbackRate = next;
		}
		// Dissolve: paint the outgoing tail first, then the incoming frame at the
		// ramp's alpha. Everything picture-locked (media, fx, layers, ink) rides
		// the same alpha; captions stay crisp and are painted after.
		const cue = dissolveCue;
		const coverage =
			cue && tail
				? dissolveCoverageAt(
						{ startSec: cue.startSec, dissolveSec: cue.durSec },
						source.currentTime
					)
				: 1;
		if (cue && tail && coverage < 1) {
			drawCover(
				ctx,
				tail,
				canvas,
				options.lookCss,
				options.mediaTransformAt
					? options.mediaTransformAt(tail.currentTime * 1000)
					: options.mediaTransform
			);
		}
		// Audio rides the same ramp: the outgoing tail fades out while the
		// incoming clip fades in, so the cut is heard as well as seen.
		if (primaryGain && tailGain) {
			const base = Math.max(0, Math.min(1, options.sourceAudioGain ?? 1));
			const mixing = !!cue && coverage < 1;
			primaryGain.gain.value = mixing ? base * coverage : base;
			tailGain.gain.value = mixing ? base * (1 - coverage) : 0;
		}
		ctx.save();
		if (cue && coverage < 1) ctx.globalAlpha = coverage;
		drawCover(
			ctx,
			source,
			canvas,
			options.lookCss,
			options.mediaTransformAt
				? options.mediaTransformAt(source.currentTime * 1000)
				: options.mediaTransform
		);
		if (options.fxWindows?.length) {
			paintFxFrame(ctx, options.fxWindows, source.currentTime * 1000, canvas);
		}
		if (options.imageLayers?.length) {
			paintImageOverlays(
				ctx,
				options.imageLayers,
				(src) => options.bitmaps?.get(src) ?? null,
				canvas,
				source.currentTime * 1000,
				options.animPainters ?? undefined
			);
		}
		if (options.drawingGroups?.length)
			paintDrawingGroups(ctx, options.drawingGroups, canvas, source.currentTime * 1000);
		ctx.restore();
		paintAll(ctx, overlays, canvas, source.currentTime * 1000);
		if (options.onProgress && sequence) {
			const win = sequence[Math.min(seqIndex, sequence.length - 1)]!;
			const inside =
				Math.min(Math.max(source.currentTime, win.startSec), win.endSec) - win.startSec;
			options.onProgress({
				percent: Math.min(
					100,
					Math.round(((seqDoneSec + Math.max(0, inside)) / Math.max(sequenceTotalSec, 0.001)) * 100)
				),
				deterministic: true
			});
		} else if (options.onProgress && endSec !== Infinity && endSec > startSec) {
			options.onProgress({
				percent: Math.min(
					100,
					Math.round(((source.currentTime - startSec) / (endSec - startSec)) * 100)
				),
				deterministic: true
			});
		} else if (options.onProgress && Number.isFinite(source.duration)) {
			options.onProgress({
				percent: Math.min(100, Math.round((source.currentTime / source.duration) * 100)),
				deterministic: true
			});
		}
		// Transition: dip to the chosen colour over the clip's first moments.
		// Painted last so nothing (captions, stickers) punches through it.
		if (sequence) {
			const win = sequence[Math.min(seqIndex, sequence.length - 1)]!;
			if (win.dipSec) {
				const coverage = dipCoverageAt(win, source.currentTime);
				if (coverage > 0) {
					ctx.save();
					ctx.globalAlpha = coverage;
					ctx.fillStyle = win.dipTo === 'white' ? '#ffffff' : '#000000';
					ctx.fillRect(0, 0, canvas.width, canvas.height);
					ctx.restore();
				}
			}
		}
		// Manual capture: this exact frame goes to the encoder (no dedupe).
		pumpFrame();
	};
	const paint = () => {
		drawFrame();
		requestAnimationFrame(paint);
	};
	if (sequence) {
		// Clip sequence: the sequencer owns playback (first window included).
		recorder.start(250);
		paint();
		await playClipSequence(
			sequence,
			source,
			recorder,
			options.signal,
			(index, doneSec) => {
				seqIndex = index;
				seqDoneSec = doneSec;
			},
			drawFrame,
			tail
				? {
						tail,
						begin: (startSec, durSec) => (dissolveCue = { startSec, durSec }),
						end: () => (dissolveCue = null)
					}
				: undefined
		);
	} else {
		source.currentTime = startSec;
		await source.play().catch(() => undefined);
		recorder.start(250);
		paint();
		await new Promise<void>((resolve) => {
			let settled = false;
			const finish = () => {
				if (settled) return;
				settled = true;
				source.removeEventListener('ended', finish);
				source.removeEventListener('timeupdate', onTick);
				clearTimeout(watchdog);
				resolve();
			};
			const onTick = () => {
				if (source.currentTime >= endSec - 0.05) {
					source.pause();
					finish();
				}
			};
			source.addEventListener('ended', finish);
			source.addEventListener('timeupdate', onTick);
			const abort = () => {
				options.signal?.removeEventListener('abort', abort);
				source.pause();
				finish();
			};
			options.signal?.addEventListener('abort', abort);
			// Wall-clock watchdog: hidden/background renderers throttle video
			// decode, so 'ended'/'timeupdate' can stall forever — the export must
			// still terminate (expected window + 5s, capped at 2 minutes).
			const spanSec =
				(endSec === Infinity ? (Number.isFinite(source.duration) ? source.duration : 30) : endSec) -
				startSec;
			const watchdog = setTimeout(finish, Math.min((spanSec / rate) * 1000 + 5000, 120_000));
		});
	}
	recorder.stop();
	// Same muxer hazard as the in-studio paths: onstop may never fire on
	// background renderers — race a force-flush instead of wedging forever.
	await Promise.race([
		done,
		new Promise<void>((resolve) =>
			setTimeout(() => {
				try {
					recorder.stop();
				} catch {
					/* already inactive */
				}
				stream.getTracks().forEach((t) => t.stop());
				resolve();
			}, 10_000)
		)
	]);
	restore();
	stream.getTracks().forEach((t) => t.stop());
	// Per-export destination teardown — the shared context and the element's
	// cached source node stay alive for the next export.
	mixDest?.disconnect();
	if (options.signal?.aborted) throw new Error('Meme export cancelled');
	const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
	if (!blob.size) throw new Error('The meme export produced an empty video');
	return { blob, mimeType: mimeType.split(';')[0] };
}
