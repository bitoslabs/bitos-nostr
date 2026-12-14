<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { browser } from '$app/environment';
	import Icon from '$lib/components/ui/Icon.svelte';
	import StudioSheet from './StudioSheet.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { media, MEDIA_PROVIDERS } from '$lib/stores/media.svelte';
	import { identity } from '$lib/nostr/identity.svelte';
	import { feed } from '$lib/nostr/feed.svelte';
	import { bitzHashLink } from '$lib/utils/bitz-links';
	import { stories } from '$lib/nostr/stories.svelte';
	import { memeSlots, type MemeSlotMedia } from '$lib/stores/meme-slots.svelte';
	import {
		createMemeDraftWriter,
		draftDrawingGroups,
		draftImageLayers,
		draftMediaFile,
		draftOverlays,
		draftSfxCues,
		MAX_DRAFT_BYTES,
		mediaToDraftDataUrl,
		readMemeDraft
	} from '$lib/stores/meme-drafts';
	import { MemeBatchQueue } from '$lib/stores/meme-batch-queue.svelte';
	import { powEstimateLabel, powPrefs } from '$lib/stores/pow-prefs.svelte';
	import {
		EXPORT_FPS_OPTIONS,
		EXPORT_IMAGE_QUALITY_OPTIONS,
		EXPORT_QUALITY_OPTIONS,
		STILL_FORMAT_OPTIONS,
		exportSettings,
		stillEncode
	} from '$lib/stores/export-settings.svelte';
	import { formatTimecode, snapToFrame, stepFrames } from '$lib/meme/timecode';
	import { aiAssistedTag } from '$lib/meme/ai-provenance';
	import { ALT_MAX_CHARS, normalizeAltText, suggestAltText } from '$lib/meme/alt-text';
	import {
		SPLIT_ROLES,
		TOTAL_BASIS_POINTS,
		splitsTagsFor,
		validateSplits,
		type SplitRow
	} from '$lib/meme/splits';
	import type { MediaProviderId } from '$lib/media/uploaders';
	import MemePostCaption from '$lib/components/bitz/MemePostCaption.svelte';
	import { rewriteMentions } from '$lib/utils/nip27';
	import type { TrackedMention } from '$lib/utils/mentions';
	import MemeDrawingSurface from '$lib/components/bitz/MemeDrawingSurface.svelte';
	import MemeEraseSurface from '$lib/components/bitz/MemeEraseSurface.svelte';
	import {
		addEraseStroke,
		DEFAULT_ERASE_RADIUS,
		MAX_ERASE_STROKES,
		removeLastEraseStroke
	} from '$lib/meme/layer-erase';
	import { BUDDY_FIGURES, type BuddyFigure } from '$lib/meme/bitz-buddy';
	import { BITZVERSE_PROPS } from '$lib/meme/bitzverse';
	import {
		imageOverlayVisibleAt,
		layerRenderKey,
		makeImageOverlay,
		type MemeImageOverlay
	} from '$lib/meme/image-overlay';
	import { LayerAssetCache } from '$lib/stores/meme-layer-assets.svelte';
	import { decodeGif, paintGifFrameAt, type DecodedGif } from '$lib/meme/gif';
	import GifPicker, { type GifChoice } from '$lib/components/feed/GifPicker.svelte';
	import { encodeAnimatedGif, type GifEncodeFrame } from '$lib/meme/gif-encode';
	import {
		MAX_DRAWING_GROUPS,
		makeDrawingStroke,
		normalizeDrawingGroups,
		paintDrawingGroups,
		type DrawingGroup,
		type DrawingTool
	} from '$lib/meme/drawing';
	import type { StudioSoundSeed } from '$lib/stores/studio-handoff.svelte';
	import { CROP_GUIDES, captionsOutsideCrop, cropRectFor } from '$lib/meme/crop-guide';
	import {
		STILL_MOTIONS,
		STILL_MOTION_DURATION_SEC,
		composeStillMotion,
		stillMotionAt
	} from '$lib/meme/still-motion';
	import {
		CAPTION_PRESETS,
		applyStyleToAll,
		captionPresetPatch,
		captionStyleOf,
		ensureKaraokeWindow,
		type CaptionStyle
	} from '$lib/meme/caption-preset';
	import {
		CAPTION_ALIGNS,
		DEFAULT_LINE_HEIGHT,
		CAPTION_POSITIONS,
		CUSTOM_SOUND_KEY,
		DEFAULT_BAR_OPACITY,
		DEFAULT_STROKE_WIDTH,
		MAX_OVERLAYS,
		MAX_SFX_CUES,
		MEME_COLORS,
		makeOverlay,
		normalizeOverlay,
		normalizeSfxCue,
		type MemeFont,
		type MemeSfxCue,
		type MemeSfxId,
		type MemeTextOverlay
	} from '$lib/meme/schema';
	import {
		CAPTION_BAR,
		CAPTION_OUTLINE_RING,
		captionAlignLayout,
		captionBarFill,
		captionOutlineColor
	} from '$lib/meme/caption-visual';
	import { SFX_BUCKETS, SFX_DURATIONS, SFX_LABELS } from '$lib/meme/sound-catalog';
	import CueTrimWaveform from '$lib/components/bitz/CueTrimWaveform.svelte';
	import { soundLibrary, type LibrarySound } from '$lib/stores/meme-sounds.svelte';
	import { overlayVisibleAt } from '$lib/meme/schema';
	import { MEME_FX_OPTIONS, fxTransformAt } from '$lib/meme/fx';
	import { memeTemplates, type SavedMemeTemplate } from '$lib/stores/meme-templates.svelte';
	import { sharedTemplatesStore } from '$lib/stores/meme-shared-templates.svelte';
	import { templateMarketplace } from '$lib/stores/template-marketplace.svelte';
	import { TEMPLATE_CATEGORIES } from '$lib/meme/template-marketplace';
	import { profiles } from '$lib/nostr/profiles.svelte';
	import { shortKey } from '$lib/utils/format';
	import Avatar from '$lib/components/ui/Avatar.svelte';
	import NoteZapDialog from '$lib/components/feed/NoteZapDialog.svelte';
	import { soundIO } from '$lib/stores/meme-sound-io.svelte';
	import { libraryDecodeSound } from '$lib/meme/suggestion-audio';
	import {
		MEME_LOOKS,
		memeLookCss,
		memeLookCssAt,
		memeLookIntensityOf,
		memeLookOf,
		type MemeLookId
	} from '$lib/meme/look';
	import {
		ADJUST_RANGE,
		DEFAULT_ADJUST,
		composeMediaFilter,
		isNeutralAdjust,
		normalizeAdjust,
		type MemeAdjust
	} from '$lib/meme/media-filter';
	import { STICKER_PACKS, isStickerOverlay, makeSticker, searchStickers } from '$lib/meme/stickers';
	import { stickerRecents } from '$lib/stores/sticker-recents.svelte';
	import {
		canRenderVideoMeme,
		cueAudioTrack,
		paintMemeBase,
		recordMeme
	} from '$lib/meme/export-pipeline';
	import { renderVideoMeme, grabVideoFrame } from '$lib/meme/render';
	import StudioAiPanel from '$lib/components/studio/ai/StudioAiPanel.svelte';
	import { audioBlobToClip, bitmapToJpegDataUrl } from '$lib/ai/media-capture';
	import type {
		ApplyResult,
		MemeToolHost,
		StudioProposalBatch,
		StudioSnapshot
	} from '$lib/ai/tools/host';
	import { hashtagsOf, POST_CAPTION_LIMIT } from '$lib/meme/post-draft';
	import { exportErrorMessage } from '$lib/meme/export-support';
	import { DEFAULT_BED_GAIN, normalizeBedGain, type MusicBedSettings } from '$lib/meme/music-bed';
	import MusicBedRow from '$lib/components/bitz/MusicBedRow.svelte';
	import MemeKaraokeText from '$lib/components/bitz/MemeKaraokeText.svelte';
	import { DEFAULT_KARAOKE_COLOR, KARAOKE_COLORS, suggestedKaraokeWindow } from '$lib/meme/karaoke';
	import {
		clipDipSec,
		clipDissolveSec,
		clipExportWindows,
		clipFreezeSec,
		clipsExportDurationSec,
		dipCoverageAt,
		dissolveCoverageAt,
		makeVideoClip,
		moveClip,
		removeClip,
		retimeCuesToClips,
		type VideoClip
	} from '$lib/meme/video-clips';
	import {
		DEFAULT_FX_INTENSITY,
		FRAME_FX_IDS,
		FRAME_FX_LABELS,
		MAX_FX_WINDOWS,
		normalizeFxWindows,
		type FrameFxId,
		type FrameFxWindow
	} from '$lib/meme/fx-track';
	import {
		composeZoomWithFraming,
		MAX_ZOOM_WINDOWS,
		normalizeZoomWindows,
		zoomTransformAt,
		type ZoomWindow
	} from '$lib/meme/zoom-track';
	import {
		MAX_SPEED_WINDOWS,
		mediaMsToExportMs,
		normalizeSpeedWindows,
		rateAt,
		shiftCuesForExportWithSpeeds,
		type SpeedWindow
	} from '$lib/meme/speed-track';
	import {
		paintImageOverlays,
		paintOverlay,
		targetSize,
		type MediaTransform
	} from '$lib/meme/render';
	import {
		remixTagsFor,
		rightsTagsFor,
		type RemixLicense,
		type RemixSource
	} from '$lib/meme/remix';
	import { fetchSourceFile } from '$lib/meme/source-fetch';
	import {
		ARTBOARDS,
		ARTBOARD_KEY,
		BLANK_CANVAS_COLORS,
		DESTINATIONS,
		LICENSE_OPTIONS,
		OUTPUT_FORMATS,
		CROP_GUIDES_KEY,
		STAGE_ZOOM_KEY,
		TEMPLATES,
		type MemeArtboardId,
		type MemeDestination,
		type MemeExportFormat,
		type MemeStudioTemplate
	} from '$lib/components/bitz/meme-studio-config';
	import type { RemixHandoff } from '$lib/components/bitz/MemeStudio.svelte';

	/**
	 * StudioMobileEditor — the native-app-style mobile shell for the Meme
	 * Studio (docs/studio-mobile-ux.md, design: docs/ui/editor-mode.html).
	 *
	 * Phase 1: full-bleed canvas + mode switcher (Image/GIF/Video), glass quick
	 * tools, bottom sheets driven by the URL (`?panel=` / `?edit=` → hardware
	 * back closes the sheet), draggable overlays on the shared MemeTextOverlay
	 * schema, undo/redo, local media pick, handoff seeding (remix / template /
	 * WIP slot) and auto-save-to-slot on exit.
	 *
	 * Phase 2: format mode in the URL (`&fmt=`), per-overlay style sheet (text /
	 * color / font / size / outline / bar / caps), trim window + playback speed
	 * for video, and meme looks (`MEME_LOOKS` CSS filters) — all persisted in
	 * the WIP slot via the same fields the desktop studio uses.
	 *
	 * Phase 3: the publish flow (`?panel=publish`, docs/ui/edit3.html Screen 6)
	 * — caption + tag pills, destinations (bitz/story/note), remix license,
	 * sensitive toggle, and the real export→upload→broadcast pipeline with a
	 * full-screen progress overlay. Rendering reuses the studio's shared
	 * primitives (`paintMemeBase` / `paintOverlay` / `recordMeme`), publishing
	 * reuses `media.upload` + `feed.postBitz` / `stories.publish` / `feed.post`.
	 *
	 * Resume loop (completed): WIP slots restore their MEDIA too —
	 * `memeSlots.slotMediaFile()` resolves the IndexedDB blob every surface
	 * saves, staged through the same ownership path as a fresh pick so
	 * re-exit keeps the bytes and overwrites the same slot (`id` rides the
	 * resume; publishing clears it). Caption/sensitive/destinations and the
	 * effect tracks restore with it, and a Drafts sheet (`?panel=drafts`,
	 * docs/ui/edit2.html draft grid) resumes in place with thumbnails
	 * (`MemeSlotMedia.previewDataUrl`).
	 *
	 * Canvas (Phase 5 slice): `?panel=canvas` picks the shared `ARTBOARDS`
	 * presets + zoom/framing; the board drives the preview stage AND the
	 * burned export (renderTarget cover-fit, mirroring the desktop studio).
	 *
	 * Draw layer (Phase 5 slice): `?panel=draw` + the Draw quick tool stage the
	 * shared `MemeDrawingSurface` over the artboard (pen/marker/eraser and
	 * shapes, colors, size, stroke undo/redo/clear). Groups use the shared
	 * DrawingGroup schema (static playback on mobile), burn under the captions
	 * via `paintDrawingGroups`, persist in the WIP slot and restore on resume.
	 *
	 * Gestures (Phase 6 slice): pinch-on-overlay scales its `size` (one undo
	 * step per gesture; no invented rotation — schema parity), two-finger
	 * pinch on the stage zooms the framing 1–4× (persisted once, on release),
	 * and light `navigator.vibrate` haptics ride the key moments (create,
	 * delete, undo/redo, pinches, restore, publish success).
	 *
	 * Batch queue (Phase 5 slice, mass production): multi-picked files line
	 * up (thumbnail strip above the toolbar); publish or Skip loads the next
	 * source while the caption layout stays — caption once, publish N times,
	 * the exact loop the /studio home advertises. Same `MemeBatchQueue`
	 * mechanics as the desktop studio.
	 *
	 * Share-target (Phase 6 slice): an OS-shared file (`sharedFile` prop from
	 * the route — SW inbox → `?shared=1`) stages like a fresh pick whenever
	 * it lands after mount, as long as the canvas is still empty.
	 *
	 * Timeline (Phase 5/6 slice): cut-at-playhead (Keep ◀/▶ — the contiguous,
	 * non-destructive window the export burns), window reset, shaded trim
	 * window on the strip, and swipe-left on the stage advancing the batch
	 * queue (1× only, never over overlays/draw/pinch).
	 *
	 * Functional completion pass: background colors (blank-canvas swap in the
	 * Canvas sheet), sticker IMAGE layers (Bitz Buddy + Bitzverse catalogs —
	 * draggable, pinch-scalable, burned via `paintImageOverlays`), animated
	 * GIF bases (decoded + canvas-clock preview, silent → true .gif export,
	 * cued → recorder video), and the full publish form — the shared
	 * `MemePostCaption` (@mentions → NIP-27 entities, limits), upload
	 * provider picker, NIP-31 alt, AI-004 provenance and rare-bitz PoW
	 * (NIP-13 mining inside postBitz with live progress).
	 *
	 * It is a SHELL over the same model as the desktop MemeStudio — no
	 * duplicated stores or schema. Multi-clip timeline, batch queue and the
	 * bitz-video restyle land in the remaining Phase 5 scope (see the doc).
	 */

	type EditorMode = 'image' | 'gif' | 'video';
	type PanelId =
		| 'meme'
		| 'text'
		| 'sticker'
		| 'trim'
		| 'look'
		| 'publish'
		| 'audio'
		| 'canvas'
		| 'drafts'
		| 'draw'
		| 'gif'
		| 'fx'
		| 'templates'
		| 'ai';

	let {
		onexit,
		onposted,
		remixHandoff = null,
		templateHandoff = null,
		slotHandoff = null,
		soundHandoff = null,
		sharedFile = null
	}: {
		onexit: () => void;
		/** After a successful publish — the route sends the creator home. */
		onposted?: () => void;
		remixHandoff?: RemixHandoff | null;
		templateHandoff?: { id: string; overlays: MemeTextOverlay[] } | null;
		slotHandoff?: string | null;
		soundHandoff?: StudioSoundSeed | null;
		/** OS share-sheet pickup (PWA share_target): staged on arrival. */
		sharedFile?: File | null;
	} = $props();

	/* ------------------------------------------------------------------ *
	 * Editor state
	 * ------------------------------------------------------------------ */

	let overlays = $state<MemeTextOverlay[]>([]);
	let selectedId = $state<string | null>(null);
	let undoDepth = $state(0);
	let redoDepth = $state(0);

	/** Meme look (CSS filter) applied to the source media, not the captions. */
	let lookId = $state<MemeLookId>('none');
	/** Strength of that look (0–1): the chain is scaled toward no-op so the
	 *  stage preview and the export read the exact same string. */
	let lookIntensity = $state(1);
	/** Manual brightness/contrast/saturation fix-up, applied after the grade. */
	let adjust = $state<MemeAdjust>({ ...DEFAULT_ADJUST });
	/** ONE media filter string for the stage preview and every export path. */
	const lookCss = $derived(composeMediaFilter(memeLookCssAt(lookId, lookIntensity), adjust));
	/** Video window (seconds) + speed — the same fields MemeSlot persists. */
	let trimStart = $state(0);
	let trimEnd = $state<number | null>(null);
	let playbackRate = $state(1);
	/** One frame on the export grid — the trim sliders move by this, so a cut
	 *  lands on a real frame instead of a rounded tenth of a second. */
	const frameStepSec = $derived(1 / exportSettings.fps);
	/** Expert clip sequence (split / delete / reorder). Mobile keeps the
	 *  SOURCE clock for its playhead; the list is the edit list, so deleted
	 *  ranges are skipped during playback and never exported. `trimStart`/
	 *  `trimEnd` stay the envelope (min start / max end) for surfaces that
	 *  don't know about clips. */
	let clips = $state<VideoClip[]>([]);
	let clipMode = $state(false);
	let selectedClipId = $state<string | null>(null);
	/** Clip being played — gaps advance to the NEXT clip in list order. */
	let activeClipIndex = 0;
	/** Source ranges the clip sequence cut out (strip shading). */
	const clipGaps = $derived.by(() => {
		if (!clipMode || !clips.length || duration <= 0) return [];
		const sorted = [...clips].sort((a, b) => a.startSec - b.startSec);
		const gaps: Array<{ start: number; end: number }> = [];
		let cursor = sorted[0]!.startSec;
		for (const clip of sorted) {
			if (clip.startSec > cursor + 0.01) gaps.push({ start: cursor, end: clip.startSec });
			cursor = Math.max(cursor, clip.endSec);
		}
		return gaps;
	});
	/** Sound-effect cues staged against media time (same schema as desktop). */
	let sfxCues = $state<MemeSfxCue[]>([]);
	/** Artboard + framing (zoom/pan) — the same model as the desktop stage;
	 *  pan is normalized -1..1 within the zoom overflow, zoom 1–4. */
	let artboardId = $state<MemeArtboardId>('source');
	let zoom = $state(1);
	let pan = $state({ x: 0, y: 0 });

	/** Effect tracks riding the remix wire — same media-time convention as
	 *  the desktop studio (z/f/s keys). Seeded from the remix handoff, burned
	 *  into every export, re-published so lineage tracks survive mobile
	 *  remixes (previously mobile silently DROPPED them from the chain). */
	let zoomWindows = $state<ZoomWindow[]>([]);
	let fxWindows = $state<FrameFxWindow[]>([]);
	let speedWindows = $state<SpeedWindow[]>([]);

	/** Sticker image layers (Bitz Buddy figures + Bitzverse props): the shared
	 *  MemeImageOverlay schema, draggable + pinch-scalable on the stage and
	 *  burned by `paintImageOverlays`. Mobile adds them without ambient motion
	 *  (static preview = static export; desktop motion editing stays desktop). */
	let imageLayers = $state<MemeImageOverlay[]>([]);
	let selectedLayerId = $state<string | null>(null);
	/** Shared layer asset cache: cross-origin byte fetches (exports never
	 *  taint), animated-GIF decode + cached export painters — the exact
	 *  machinery the desktop studio runs. */
	const layerAssets = new LayerAssetCache();
	const layerBitmapFor = (src: string) => layerAssets.bitmaps.get(src) ?? null;

	/** Layers as RENDERED: cut-outs and brush masks swap in a processed key. */
	const renderImageLayers = $derived(
		imageLayers.map((layer) => {
			const key = layerRenderKey(layer);
			return key === layer.src ? layer : { ...layer, src: key };
		})
	);

	/** Keep processed bitmaps warm when a layer carries a cut-out or mask.
	 *  Debounced so a fast brush stroke does not encode every intermediate
	 *  mask (each render allocates a full-size canvas). */
	let layerRenderTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const jobs = imageLayers
			.filter((layer) => layer.bg || layer.erase?.length)
			.map((layer) => ({ src: layer.src, bg: layer.bg, erase: layer.erase }));
		clearTimeout(layerRenderTimer);
		if (!jobs.length) return;
		layerRenderTimer = setTimeout(() => {
			for (const job of jobs) {
				void layerAssets.ensureLayerRender(job.src, { bg: job.bg, erase: job.erase }, () => {
					imageLayers = [...imageLayers];
				});
			}
		}, 120);
		return () => clearTimeout(layerRenderTimer);
	});

	/** Exports must not race a still-processing cut-out. */
	async function ensureCutouts(): Promise<void> {
		for (const layer of imageLayers) {
			if (!layer.bg && !layer.erase?.length) continue;
			await layerAssets.ensureLayerRender(layer.src, { bg: layer.bg, erase: layer.erase }, () => {
				imageLayers = [...imageLayers];
			});
		}
	}

	async function cacheLayerBitmap(src: string): Promise<boolean> {
		return layerAssets.cacheBitmap(src, () => (imageLayers = [...imageLayers]));
	}

	/** Warm an animated layer: bitmap (preview/stills) + decode (exports). */
	async function cacheLayerAssets(src: string): Promise<void> {
		await cacheLayerBitmap(src);
		if (layerAssets.looksAnimatedMedia(src)) await layerAssets.cacheGif(src);
	}

	/** GIF library pick as a STICKER layer (Giphy stickers are transparent
	 *  cut-outs): the <img> preview animates natively, exports run the shared
	 *  gifLayerPainter through the asset cache — desktop parity. */
	function addGifLayer(gif: GifChoice) {
		if (imageLayers.length >= 24) {
			toasts.warning('Sticker layers cap out at 24');
			return;
		}
		snapshot();
		const aspect = gif.width && gif.height ? gif.width / gif.height : 1;
		const layer = makeImageOverlay(gif.url, aspect, { index: imageLayers.length });
		if (!layer) return;
		imageLayers = [...imageLayers, layer];
		selectedLayerId = layer.id;
		selectedId = null;
		void cacheLayerAssets(gif.url);
		haptic();
	}

	function addBuddyLayer(figure: BuddyFigure) {
		if (imageLayers.length >= 24) {
			toasts.warning('Sticker layers cap out at 24');
			return;
		}
		snapshot();
		const layer = makeImageOverlay(figure.src, 1, { index: imageLayers.length });
		if (!layer) return;
		imageLayers = [...imageLayers, layer];
		selectedLayerId = layer.id;
		selectedId = null;
		void cacheLayerBitmap(figure.src);
		haptic();
	}

	function removeLayer(id: string) {
		imageLayers = imageLayers.filter((l) => l.id !== id);
		if (selectedLayerId === id) selectedLayerId = null;
		haptic();
	}

	/** Enable the cut-out with the image's real border color (desktop parity). */
	async function enableLayerCutout(layer: MemeImageOverlay): Promise<void> {
		const color =
			(await layerAssets.sampleCornerColor(layer.src, () => {
				imageLayers = [...imageLayers];
			})) ?? '#ffffff';
		patchLayer(layer.id, { bg: { color, tolerance: 24 } });
	}

	// ---- eraser brush (cut-out cleanup, desktop parity) -----------------------
	let erasingLayerId = $state<string | null>(null);
	let eraseBrushPct = $state(Math.round(DEFAULT_ERASE_RADIUS * 100));

	function startLayerErase(id: string): void {
		selectedLayerId = id;
		erasingLayerId = id;
		haptic();
	}

	function stopLayerErase(): void {
		erasingLayerId = null;
	}

	function commitLayerErase(
		layerId: string,
		stroke: { points: Array<[number, number]>; r: number }
	): void {
		const layer = imageLayers.find((item) => item.id === layerId);
		if (!layer) return;
		const patch = addEraseStroke(layer, stroke);
		if (!patch) {
			toasts.info(`Eraser strokes cap out at ${MAX_ERASE_STROKES} — undo or clear some`);
			return;
		}
		patchLayer(layerId, patch);
	}

	function undoLayerErase(layerId: string): void {
		const layer = imageLayers.find((item) => item.id === layerId);
		if (!layer?.erase?.length) return;
		patchLayer(layerId, removeLastEraseStroke(layer.erase));
	}

	// Selecting another layer (or losing this one) ends the brush.
	$effect(() => {
		if (erasingLayerId && selectedLayerId !== erasingLayerId) erasingLayerId = null;
	});

	function patchLayer(id: string, patch: Partial<MemeImageOverlay>) {
		imageLayers = imageLayers.map((l) => (l.id === id ? { ...l, ...patch } : l));
	}

	/** Duplicate a sticker layer (desktop `onDuplicateLayer` parity): copy
	 *  nudged down-right so both stay grabbable. */
	function duplicateLayer(id: string) {
		const src = imageLayers.find((l) => l.id === id);
		if (!src) return;
		if (imageLayers.length >= 24) {
			toasts.warning('Sticker layers cap out at 24');
			return;
		}
		imageLayers = [
			...imageLayers,
			{
				...src,
				id: crypto.randomUUID(),
				x: Math.min(0.9, src.x + 0.05),
				y: Math.min(0.9, src.y + 0.06)
			}
		];
		selectedLayerId = null;
		haptic();
	}

	/** Draw layer (`?panel=draw` + the Draw quick tool): the shared
	 *  DrawingGroup schema painted by `paintDrawingGroups` — same model as
	 *  the desktop studio, staged live by `MemeDrawingSurface`. Mobile groups
	 *  stay `static` playback (always visible); replay timing lands with the
	 *  multi-clip timeline. */
	let drawingGroups = $state<DrawingGroup[]>([]);
	let drawActive = $state(false);
	let drawingTool = $state<DrawingTool>('pen');
	let drawingColor = $state('#ffffff');
	/** Stroke width as a fraction of canvas height (desktop default). */
	let drawingWidth = $state(0.012);
	let drawingUndo: DrawingGroup[][] = [];
	let drawingRedo: DrawingGroup[][] = [];
	let drawingUndoDepth = $state(0);
	let drawingRedoDepth = $state(0);

	/** The WIP slot this canvas resumed (null = a fresh draft). Re-exit
	 *  overwrites the same slot instead of duplicating it; publishing
	 *  removes it (a finished meme is no longer work in progress). */
	let resumedSlotId = $state<string | null>(null);
	/** Selected cue in the Sounds sheet — the waveform trim editor follows it. */
	let selectedCueId = $state<string | null>(null);
	let resumedLabel = $state('');
	let resumedMedia = $state<MemeSlotMedia | null>(null);

	let stageEl = $state<HTMLDivElement | null>(null);
	/** Natural media size (for the `source` artboard's aspect + export size). */
	let mediaNatural = $state({ w: 0, h: 0 });

	const mediaTransform = $derived<MediaTransform>({ scale: zoom, x: pan.x, y: pan.y });
	/** Stage aspect ratio (w/h). Presets use their frame; `source` follows the
	 *  media itself (9:16 fallback until metadata loads). */
	const stageAspect = $derived.by(() => {
		const board = ARTBOARDS.find((a) => a.id === artboardId);
		if (board && board.w > 0 && board.h > 0) return board.w / board.h;
		if (mediaNatural.w > 0 && mediaNatural.h > 0) return mediaNatural.w / mediaNatural.h;
		return 9 / 16;
	});
	/** Crop guides — what a 4:5 feed / 1:1 preview re-frames away. Preview-only. */
	let showCropGuides = $state(false);
	const captionsOutsideFeed = $derived(
		captionsOutsideCrop(
			overlays,
			cropRectFor(stageAspect, 1, CROP_GUIDES.find((g) => g.id === 'feed')?.aspect ?? 0.8)
		)
	);
	const cropGuideRects = $derived(
		CROP_GUIDES.map((guide) => ({
			...cropRectFor(stageAspect, 1, guide.aspect),
			id: guide.id,
			label: guide.label
		}))
	);
	/** Export canvas dims — the artboard preset, or the source's own frame
	 *  capped (mirrors the desktop studio's `renderTarget` exactly, so the
	 *  preview stage and the burned export are the same shape). */
	const renderTarget = $derived.by(() => {
		const board = ARTBOARDS.find((a) => a.id === artboardId);
		if (board && board.w > 0) return { width: board.w, height: board.h };
		if (mediaNatural.w > 0 && mediaNatural.h > 0)
			return targetSize({ width: mediaNatural.w, height: mediaNatural.h });
		return { width: 1080, height: 1920 };
	});
	/** Even, non-zero canvas dims for the recorder (h.264 rejects odd edges). */
	function evenSize(size: { width: number; height: number }) {
		return {
			width: Math.max(2, size.width - (size.width % 2)),
			height: Math.max(2, size.height - (size.height % 2))
		};
	}

	/** Light haptic tick for native-feel feedback (no-op on unsupported
	 *  platforms — e.g. iOS Safari; Android + installed PWAs buzz). Accepts a
	 *  single duration or a buzz-pause pattern. */
	function haptic(pattern: number | number[] = 8) {
		try {
			navigator.vibrate?.(pattern);
		} catch {
			/* vibration blocked — purely optional feedback */
		}
	}

	/** Restore framing prefs (shared keys with the desktop studio). */
	$effect(() => {
		if (!browser) return;
		if (localStorage.getItem(CROP_GUIDES_KEY) === '1') showCropGuides = true;
		const savedZoom = Number(localStorage.getItem(STAGE_ZOOM_KEY));
		if (Number.isFinite(savedZoom) && savedZoom >= 1 && savedZoom <= 4) zoom = savedZoom;
		const savedBoard = localStorage.getItem(ARTBOARD_KEY) as MemeArtboardId | null;
		if (savedBoard && ARTBOARDS.some((a) => a.id === savedBoard)) artboardId = savedBoard;
	});

	function persistFraming() {
		if (!browser) return;
		try {
			localStorage.setItem(STAGE_ZOOM_KEY, String(zoom));
			localStorage.setItem(ARTBOARD_KEY, artboardId);
		} catch {
			/* prefs are best-effort */
		}
	}

	function setArtboard(id: MemeArtboardId) {
		artboardId = id;
		pan = { x: 0, y: 0 };
		persistFraming();
		haptic();
	}

	/** Active solid-color background (highlights the swatch when the base IS
	 *  the blank canvas; unknown after a resume). */
	let blankBg = $state<string | null>(null);

	/** Solid-color background: swap the base media to a blank canvas at the
	 *  artboard's size in the chosen color — captions, drawings, layers and
	 *  sound cues survive (the desktop studio's applyBackgroundColor). */
	async function applyBackgroundColor(color: string) {
		try {
			const size =
				artboardId === 'source'
					? { width: 1080, height: 1920 }
					: { width: renderTarget.width, height: renderTarget.height };
			const canvas = document.createElement('canvas');
			canvas.width = size.width;
			canvas.height = size.height;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('no canvas');
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
			if (!blob) throw new Error('no blob');
			stageMediaFile(new File([blob], `blank-${Date.now()}.png`, { type: 'image/png' }));
			// A blank canvas IS the layout — keep everything editable on top.
			lookId = 'none';
			adjust = { ...DEFAULT_ADJUST };
			musicSoundId = null;
			musicGain = DEFAULT_BED_GAIN;
			musicLoop = true;
			zoomWindows = [];
			fxWindows = [];
			speedWindows = [];
			trimStart = 0;
			trimEnd = null;
			selectedId = null;
			blankBg = color;
			haptic();
		} catch {
			toasts.error('Could not set that background color');
		}
	}

	function setZoom(next: number) {
		zoom = Math.min(4, Math.max(1, next));
		if (zoom === 1) pan = { x: 0, y: 0 };
		persistFraming();
	}

	/** Pan drag on the stage (zoomed-in framing). */
	let panDrag: { startX: number; startY: number; x: number; y: number } | null = null;

	/* Two-finger pinch on the stage background zooms the canvas framing
	 * (1–4×, the same `zoom` the Canvas sheet's slider drives — midpoint
	 * anchoring stays with the existing pan drag). */
	// Plain Map on purpose: raw pointer bookkeeping, never rendered.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const stagePointers = new Map<number, { x: number; y: number }>();
	let stagePinch: { baseDist: number; baseZoom: number } | null = null;
	/** Single-pointer swipe tracker (1× only) — see onStagePointerUp. */
	let swipe: { startX: number; startY: number; pointerId: number } | null = null;

	function stagePointerDist(): number {
		const pts = [...stagePointers.values()];
		return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
	}

	function onStagePointerDown(event: PointerEvent) {
		if ((event.target as HTMLElement).closest('[data-overlay]')) return; // overlay owns it
		stagePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (stagePointers.size === 2) {
			panDrag = null; // the gesture owns the stage now
			swipe = null;
			stagePinch = { baseDist: stagePointerDist(), baseZoom: zoom };
			haptic();
			return;
		}
		if (zoom <= 1) {
			// No pan at 1× — but a left swipe may still advance the batch queue
			// (Phase 6 swipe-between-clips), so track the gesture.
			swipe = { startX: event.clientX, startY: event.clientY, pointerId: event.pointerId };
			return;
		}
		panDrag = { startX: event.clientX, startY: event.clientY, x: pan.x, y: pan.y };
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function onStagePointerMove(event: PointerEvent) {
		if (stagePointers.has(event.pointerId))
			stagePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (stagePinch) {
			if (stagePointers.size < 2) return;
			const scale = stagePointerDist() / Math.max(1, stagePinch.baseDist);
			zoom = Math.min(4, Math.max(1, stagePinch.baseZoom * scale));
			if (zoom === 1) pan = { x: 0, y: 0 };
			return;
		}
		if (!panDrag || !stageEl) return;
		const rect = stageEl.getBoundingClientRect();
		// Visual pan travel is pan * (zoom-1)/2 * size, so Δpan = Δpx * 2 / ((zoom-1) * size).
		const step = 2 / Math.max(0.001, zoom - 1);
		const nx = panDrag.x + ((event.clientX - panDrag.startX) / rect.width) * step;
		const ny = panDrag.y + ((event.clientY - panDrag.startY) / rect.height) * step;
		pan = { x: Math.min(1, Math.max(-1, nx)), y: Math.min(1, Math.max(-1, ny)) };
	}

	function onStagePointerUp(event: PointerEvent) {
		stagePointers.delete(event.pointerId);
		if (stagePinch) {
			if (stagePointers.size < 2) {
				stagePinch = null;
				persistFraming(); // one storage write after the gesture, not per frame
			}
			return;
		}
		// Swipe-between-clips: a decisive LEFT swipe on the stage background
		// (1×, not an overlay/draw/pinch) advances the batch queue — the
		// native-feel shortcut for the Skip button.
		const s = swipe;
		swipe = null;
		if (s && s.pointerId === event.pointerId && batch.remaining > 0) {
			const dx = event.clientX - s.startX;
			const dy = event.clientY - s.startY;
			if (dx < -60 && Math.abs(dx) > 2 * Math.abs(dy)) {
				void stageNextQueued().then((staged) => {
					if (!staged) return;
					haptic();
					toasts.info(
						batch.remaining > 0
							? `Next clip — ${batch.remaining} left in queue`
							: 'Last clip in the queue'
					);
				});
				return;
			}
		}
		panDrag = null;
	}

	/** Media in the canvas. `ownedUrl` marks blob: URLs this shell created. */
	let mediaUrl = $state<string | null>(null);
	let mediaKind = $state<'image' | 'video' | null>(null);
	/** `$state`: the auto-draft serializes the media when this changes. As a
	 *  plain `let` the draft effect ran once at mount with `null` and never
	 *  again — a crash/refresh then recovered the captions but not the source. */
	let pickedFile = $state<File | null>(null);
	let ownedUrl: string | null = null;

	/** Undo/redo history (plain snapshots; depths carry reactivity). */
	/** Undo covers the whole stage: captions, sticker layers, trim window,
	 *  look and the effect tracks. Captions/layers used to be the only fields
	 *  (multi-delete was unrecoverable); trim/look/zoom were missing, so an
	 *  approved AI trim said “undo with ↶” and the button did nothing. Desktop
	 *  history carries the same fields. */
	interface UndoState {
		overlays: MemeTextOverlay[];
		imageLayers: MemeImageOverlay[];
		sfxCues: MemeSfxCue[];
		fxWindows: FrameFxWindow[];
		speedWindows: SpeedWindow[];
		zoomWindows: ZoomWindow[];
		trimStart: number;
		trimEnd: number | null;
		playbackRate: number;
		lookId: MemeLookId;
		lookIntensity: number;
		adjust: MemeAdjust;
		musicSoundId: string | null;
		musicGain: number;
		musicLoop: boolean;
		clips: VideoClip[];
		clipMode: boolean;
		selectedClipId: string | null;
		/** Publish caption draft — an approved AI caption is one undo step. */
		caption: string;
	}
	const undoStack: UndoState[] = [];
	const redoStack: UndoState[] = [];

	let videoEl = $state<HTMLVideoElement | null>(null);
	let playing = $state(false);
	let currentTime = $state(0);
	let duration = $state(0);

	let canvasEl = $state<HTMLDivElement | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	/* Sheet inputs */
	let memeTop = $state('');
	let memeBottom = $state('');
	let memeFont = $state<MemeFont>('impact');
	let freeText = $state('');

	/* ------------------------------------------------------------------ *
	 * URL values seed the first editor view for deep links. Subsequent panel and
	 * mode interactions stay in component state so they never reload the editor.
	 * ------------------------------------------------------------------ */

	const panelParam = $derived(page.url.searchParams.get('panel'));
	let panel = $state<PanelId | null>(
		untrack(() =>
			panelParam === 'meme' ||
			panelParam === 'text' ||
			panelParam === 'sticker' ||
			panelParam === 'trim' ||
			panelParam === 'look' ||
			panelParam === 'publish' ||
			panelParam === 'audio' ||
			panelParam === 'canvas' ||
			panelParam === 'drafts' ||
			panelParam === 'draw' ||
			panelParam === 'gif' ||
			panelParam === 'fx' ||
			panelParam === 'templates' ||
			panelParam === 'ai'
				? panelParam
				: null
		)
	);
	const fmtParam = $derived(page.url.searchParams.get('fmt'));
	let modeOverride = $state<EditorMode | null>(null);
	const requestedMode = $derived(modeOverride ?? fmtParam);
	// The mode tabs follow MEDIA REALITY first: the URL `fmt` only wins when
	// it is not contradicted by what is staged (a stale fmt=image used to hide
	// the GIF clock behind an Image toolbar). `setMode` below routes stranded
	// tabs (GIF with a still staged → the library) instead of dead toolbars.
	const mode = $derived<EditorMode>(
		mediaKind === 'video'
			? 'video'
			: mediaKind === 'image' && !gifDecoded()
				? requestedMode === 'gif' || requestedMode === 'video'
					? requestedMode
					: 'image'
				: requestedMode === 'image' || requestedMode === 'gif' || requestedMode === 'video'
					? requestedMode
					: 'image'
	);
	/** True when the URL pins a mode the staged media cannot deliver — the
	 *  tab renders but tapping it routes to the library instead of a dead end. */
	const modeStranded = $derived.by(() => {
		if (mediaKind === 'video') return mode === 'image' || mode === 'gif';
		if (gifDecoded()) return mode === 'image' || mode === 'video';
		if (mediaKind === 'image') return mode === 'gif' || mode === 'video';
		return mode !== null && mode !== 'image';
	});

	/** Animated GIF base accessor — declared as a hoistable function so the
	 *  URL-derived `mode` above can read it before the $state lands. */
	function gifDecoded(): DecodedGif | null {
		return gif;
	}
	let editingId = $state<string | null>(page.url.searchParams.get('edit'));
	const editing = $derived(overlays.find((o) => o.id === editingId) ?? null);
	/** Copied caption look — survives closing the sheet, like the desktop ⌥⌘C. */
	let captionStyleClipboard = $state<CaptionStyle | null>(null);

	/** Layer style sheet — second tap on a selected sticker. */
	let layerEditingId = $state<string | null>(page.url.searchParams.get('layer'));
	const layerEditing = $derived(imageLayers.find((l) => l.id === layerEditingId) ?? null);

	function openLayerEdit(id: string) {
		panel = null;
		editingId = null;
		layerEditingId = id;
	}

	function openPanel(next: PanelId) {
		editingId = null;
		layerEditingId = null;
		panel = next;
	}

	function setMode(next: EditorMode) {
		if (next === mode && !modeStranded) return;
		// A tab the staged media cannot deliver is a SHORTCUT, not a dead end:
		//  • GIF with no animated base → open the GIF library to pick one
		//  • Image with video/GIF staged → a still export of the playhead frame
		//    (legit), so it just switches the toolbar
		//  • Video with a still + no cues → the Audio sheet (a cue makes a video)
		if (next === 'gif' && !gif && mediaKind !== 'video') {
			modeOverride = next;
			openPanel('gif');
			if (!mediaUrl) toasts.info('Pick a GIF from the library or your camera roll');
			return;
		}
		if (next === 'video' && mediaKind === 'image' && !sfxCues.length) {
			openPanel('audio');
			toasts.info('Add a sound cue — sound memes export as video');
			return;
		}
		modeOverride = next;
		panel = null;
		editingId = null;
		layerEditingId = null;
	}

	function openEdit(id: string) {
		snapshot(); // one undo step for the whole edit session
		panel = null;
		layerEditingId = null;
		editingId = id;
	}

	/** Close the current sheet without changing the editor route. */
	function closeSheet() {
		if (publishBusy || pubPhase === 'done') return;
		soundIO.stopPreview();
		panel = null;
		editingId = null;
		layerEditingId = null;
	}

	/* ------------------------------------------------------------------ *
	 * Remix handoff (bitz page → mobile studio)
	 * ------------------------------------------------------------------ */

	/** True while the remix source streams in (progress scrim on the canvas). */
	let remixLoading = $state(false);
	/** Progress percent 0–100 (0 = still connecting / unknown length). */
	let remixLoadPercent = $state(0);
	/** What is downloading (handoff label) — shown in the scrim copy. */
	let remixLoadLabel = $state('');

	/** True while a WIP draft's media restores from project storage — the
	 *  canvas shows the same scrim as a remix load so the restore never
	 *  flashes a half-seeded stage. */
	let draftLoading = $state(false);
	let draftLabel = $state('');

	/** One shared loading scrim for both async seeds (remix fetch / draft
	 *  restore): kind varies the copy + progress treatment. */
	const loadingScrim = $derived(
		remixLoading
			? {
					kind: 'remix' as const,
					icon: 'i-lucide-wand-sparkles',
					label: remixLoadLabel || 'the remix source'
				}
			: draftLoading
				? { kind: 'draft' as const, icon: 'i-lucide-history', label: draftLabel }
				: null
	);

	/** Stage media bytes as the shell's current source (shared by the remix
	 *  seeder and the file picker so both own one blob-URL lifecycle). */
	function setMediaFile(file: File) {
		if (ownedUrl) URL.revokeObjectURL(ownedUrl);
		ownedUrl = URL.createObjectURL(file);
		pickedFile = file;
		mediaUrl = ownedUrl;
		mediaKind = file.type.startsWith('video/') ? 'video' : 'image';
		// A different source invalidates the cut sequence. Saved-project restores
		// assign their own list right after this call.
		clips = [];
		clipMode = false;
		selectedClipId = null;
		activeClipIndex = 0;
		void decodeStagedGif(file);
	}

	/** Decoded animated GIF base (null for everything else). GIFs preview on
	 *  a canvas clock and export through the shared GIF encoder — a picked
	 *  .gif is NEVER frozen into its first frame. */
	let gif = $state<DecodedGif | null>(null);
	let gifCanvasEl = $state<HTMLCanvasElement | null>(null);
	/** GIF transport (the canvas clock): pause + scrub feed the timeline. */
	let gifPlaying = $state(true);
	/** Track-rows editor toggle under the timeline strip. */
	let tracksOpen = $state(false);

	async function decodeStagedGif(file: File) {
		gif?.close();
		gif = null;
		if (file.type !== 'image/gif') {
			// A plain still has no timeline clock — clear the GIF's leftovers.
			duration = 0;
			currentTime = 0;
			return;
		}
		try {
			const decoded = await decodeGif(await file.arrayBuffer());
			if (pickedFile === file && decoded.frames.length > 1) {
				gif = decoded;
				mediaNatural = { w: decoded.width, h: decoded.height };
				// The timeline's clock: cues, markers and scrubbing all share it.
				duration = decoded.duration;
				currentTime = 0;
				gifPlaying = true;
			} else {
				decoded.close();
			}
		} catch {
			toasts.warning('That GIF could not be decoded — it will publish as a still');
		}
	}

	/** Load the remix source through the shared fetcher (proxy retry + type +
	 *  size gates) instead of pointing <img>/<video> at the remote URL: cross-
	 *  origin elements used to render a blank canvas and taint exports. The
	 *  lineage + credit ride the publish tags exactly like the desktop studio. */
	async function seedRemixHandoff(handoff: RemixHandoff): Promise<void> {
		remixLoading = true;
		remixLoadPercent = 0;
		const label = handoff.label || 'a bitz';
		remixLoadLabel = label;
		const source = await fetchSourceFile(handoff.mediaUrl, {
			label: 'remix-source',
			accept: handoff.mediaType,
			onProgress: (percent) => (remixLoadPercent = percent)
		});
		remixLoading = false;
		if (!source.ok || !source.file) {
			toasts.warning(
				`${source.error ?? 'Could not load the source'} — pick your own clip to continue this remix`
			);
			return;
		}
		setMediaFile(source.file);
		// Fresh media ⇒ fresh trim; the LOOK + effect tracks ride the remix
		// wire (`l`/`z`/`f`/`s`) — a desktop meme's zoom/fx/speed survives a
		// mobile remix instead of silently vanishing from the lineage.
		lookId = memeLookOf(handoff.lookId);
		lookIntensity = memeLookIntensityOf(handoff.lookIntensity);
		adjust = normalizeAdjust(handoff.adjust);
		zoomWindows = normalizeZoomWindows(handoff.zoomWindows ?? []);
		fxWindows = normalizeFxWindows(handoff.fxWindows ?? []);
		speedWindows = normalizeSpeedWindows(handoff.speedWindows ?? []);
		trimStart = 0;
		trimEnd = null;
		if (handoff.overlays?.length)
			overlays = handoff.overlays
				.filter((o): o is MemeTextOverlay => !!o && typeof (o as MemeTextOverlay).text === 'string')
				.map((o) => ({ ...o, id: `${o.id}` }));
		remixSource = { eventId: handoff.eventId, pubkey: handoff.pubkey, relays: handoff.relays };
		sourceCredit = `remix of ${label}`.slice(0, 140);
	}

	/** Current remix lineage — publishes as remix + meme + attribution tags. */
	let remixSource = $state<RemixSource | null>(null);
	/** Attribution credit stamped on the publish (S-013 automatic credit). */
	let sourceCredit = $state('');

	/** Restore a WIP slot onto the canvas — a FULL resume, not a layout swap.
	 *  Media resolves through `memeSlots.slotMediaFile()` (IndexedDB blob or
	 *  data URL) and stages via the same ownership path as a fresh pick, so
	 *  `pickedFile` is set and re-saving keeps the bytes. The old restore was
	 *  dataUrl-only — every slot saved by `saveMediaFile` (blob-only) resumed
	 *  captions with NO media, and re-exit then dropped the media entirely. */
	async function seedSlotHandoff(slotId: string): Promise<void> {
		const slot = memeSlots.list.find((s) => s.id === slotId);
		if (!slot) return;
		draftLoading = true;
		draftLabel = slot.label;
		try {
			const mediaFile = await memeSlots.slotMediaFile(slot);
			if (mediaFile) {
				setMediaFile(mediaFile);
			} else if (slot.media) {
				toasts.warning('The saved media could not be restored — pick the source again');
			}
		} catch {
			toasts.warning('The saved media could not be restored — pick the source again');
		} finally {
			draftLoading = false;
		}
		overlays = slot.overlays.map((o) => ({ ...o }));
		sfxCues = slot.sfxCues.map((c) => ({ ...c }));
		imageLayers = slot.imageLayers.map((l) => ({ ...l }));
		for (const layer of imageLayers) void cacheLayerAssets(layer.src);
		lookId = memeLookOf(slot.lookId);
		lookIntensity = memeLookIntensityOf(slot.lookIntensity);
		adjust = normalizeAdjust(slot.adjust);
		musicSoundId = slot.musicSoundId ?? null;
		musicGain = normalizeBedGain(slot.musicGain);
		musicLoop = slot.musicLoop !== false;
		zoomWindows = normalizeZoomWindows(slot.zoomWindows ?? []);
		fxWindows = normalizeFxWindows(slot.fxWindows ?? []);
		speedWindows = normalizeSpeedWindows(slot.speedWindows ?? []);
		if (slot.mediaKindValue === 'video') {
			trimStart = slot.trimStartSec;
			trimEnd = slot.trimEndSec;
			playbackRate = slot.playbackRate;
		} else {
			trimStart = 0;
			trimEnd = null;
			playbackRate = 1;
		}
		caption = slot.caption;
		altText = slot.altText ?? '';
		sensitive = slot.sensitive;
		destinations = slot.destinations?.length ? [...slot.destinations] : [slot.destination];
		drawingGroups = normalizeDrawingGroups(slot.drawingGroups);
		drawingUndo = [];
		drawingRedo = [];
		drawingUndoDepth = 0;
		drawingRedoDepth = 0;
		resumedSlotId = slot.id;
		resumedLabel = slot.label;
		resumedMedia = slot.media;
		// Expert clip sequence rides the slot (the schema keeps it now).
		clips = parseClips(slot.clips);
		clipMode = clips.length > 0;
		selectedClipId = clips[0]?.id ?? null;
		activeClipIndex = 0;
		if (clipMode) clipEnvelope();
		selectedId = null;
		toasts.info(`“${slot.label}” restored`);
		haptic(15);
	}

	/* ------------------------------------------------------------------ *
	 * Handoff seeding (one-shot, mirrors MemeStudio's latch pattern)
	 * ------------------------------------------------------------------ */

	let handoffApplied = false;
	$effect(() => {
		if (handoffApplied) return;
		handoffApplied = true;

		if (remixHandoff) {
			void seedRemixHandoff(remixHandoff);
			return;
		}
		if (slotHandoff) {
			void seedSlotHandoff(slotHandoff);
			return;
		}
		if (templateHandoff) {
			overlays = templateHandoff.overlays.map((o, i) => ({
				...o,
				id: `${templateHandoff.id}-${i}`
			}));
			return;
		}
		// No explicit handoff: crash/refresh recovery owns the canvas (F-010).
		void restoreAutoDraft();
	});

	/** Sound handoff (Sounds page “Use sound”): stage the picked synth sound
	 *  as the first cue — only on a clean cue sheet (mirrors the desktop). */
	let soundSeedApplied = false;
	$effect(() => {
		if (soundSeedApplied || !soundHandoff) return;
		soundSeedApplied = true;
		if (soundHandoff.kind !== 'synth' || sfxCues.length) return;
		addSfxCue(soundHandoff.id as MemeSfxId);
		toasts.info(
			`${soundHandoff.label ?? SFX_LABELS[soundHandoff.id as MemeSfxId]} staged at the playhead`,
			3500
		);
	});

	/** OS share-sheet pickup (PWA share_target → ?shared=1): the file lands
	 *  from the service worker's inbox shortly after mount (its stash write
	 *  races the cold-start navigation), so this latches whenever it arrives —
	 *  as long as the canvas is still empty (an explicit in-editor pick wins
	 *  over a stale share). */
	let sharedStaged = false;
	$effect(() => {
		if (sharedStaged || !sharedFile) return;
		sharedStaged = true;
		if (mediaUrl) return;
		stageMediaFile(sharedFile, { fresh: true });
		toasts.info('Shared media staged — caption it and publish', 3500);
		haptic(15);
	});

	/* ------------------------------------------------------------------ *
	 * Crash/refresh auto-recovery (plan F-010, shared with the desktop
	 * studio via MEME_DRAFT_KEY): a debounced auto-draft of the whole
	 * creative state; a refresh or crash restores it on next open. Explicit
	 * handoffs (remix/slot/template/share) own the canvas — never recovery.
	 * ------------------------------------------------------------------ */

	const draftWriter = createMemeDraftWriter();
	/** Serialized source media (small files only; videos usually exceed the
	 *  3.5 MB localStorage budget — those restore overlays-only, like desktop). */
	let draftMedia = $state<{ dataUrl: string; name: string; mimeType: string } | null>(null);

	$effect(() => {
		const file = pickedFile;
		draftMedia = null;
		if (!file || file.size > MAX_DRAFT_BYTES) return;
		void mediaToDraftDataUrl(file).then((m) => {
			if (m && pickedFile === file) draftMedia = m;
		});
	});

	$effect(() => {
		// Track the whole creative state (reads arm the effect).
		void overlays;
		void sfxCues;
		void imageLayers;
		void drawingGroups;
		void caption;
		void sensitive;
		void destinations;
		void lookId;
		void zoom;
		void pan;
		void trimStart;
		void trimEnd;
		void playbackRate;
		void fxWindows;
		void speedWindows;
		void zoomWindows;
		void clips;
		void clipMode;
		void draftMedia;
		void altText;
		// Never clobber a good draft with an empty canvas — the writer only
		// fires once there is something worth recovering.
		if (
			!draftMedia &&
			!overlays.length &&
			!sfxCues.length &&
			!imageLayers.length &&
			!drawingGroups.length &&
			!fxWindows.length &&
			!speedWindows.length &&
			!zoomWindows.length &&
			!clips.length &&
			!caption.trim()
		)
			return;
		draftWriter.write({
			media: draftMedia,
			overlays,
			caption,
			altText: normalizeAltText(altText),
			sensitive,
			destination: destinations[0] ?? 'bitz',
			destinations,
			selectedId,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId: musicSoundId ?? undefined,
			musicGain,
			musicLoop,
			mediaTransform: { scale: zoom, x: pan.x, y: pan.y },
			sfxCues,
			imageLayers,
			drawingGroups,
			fxWindows,
			speedWindows,
			zoomWindows,
			trimStartSec: trimStart,
			trimEndSec: trimEnd,
			playbackRate,
			...(clipMode && clips.length
				? { clips: clips.map((clip) => ({ ...clip })), expertTimeline: true }
				: {})
		});
	});

	/** Flush pending writes on unmount (a crash skips this — localStorage
	 *  already holds the last debounce). */
	$effect(() => {
		return () => draftWriter.flush();
	});

	/** Restore the auto-draft once on mount — only when no explicit handoff
	 *  owns the canvas (the desktop studio's rule). */
	async function restoreAutoDraft(): Promise<void> {
		const draft = readMemeDraft();
		if (!draft) return;
		const overlays2 = draftOverlays(draft);
		const cues = draftSfxCues(draft);
		const layers = draftImageLayers(draft);
		const drawings = draftDrawingGroups(draft);
		const media = (await draftMediaFile(draft))?.file ?? null;
		if (media) {
			setMediaFile(media);
			blankBg = null;
			if (media.type === 'image/gif') void decodeStagedGif(media);
		}
		overlays = overlays2;
		sfxCues = cues;
		imageLayers = layers;
		for (const layer of imageLayers) void cacheLayerAssets(layer.src);
		drawingGroups = drawings;
		fxWindows = normalizeFxWindows(draft.fxWindows);
		speedWindows = normalizeSpeedWindows(draft.speedWindows);
		zoomWindows = normalizeZoomWindows(draft.zoomWindows);
		trimStart = Math.max(0, draft.trimStartSec ?? 0);
		trimEnd = draft.trimEndSec ?? null;
		playbackRate = Math.min(2, Math.max(0.5, draft.playbackRate ?? 1));
		lookIntensity = memeLookIntensityOf(draft.lookIntensity);
		adjust = normalizeAdjust(draft.adjust);
		musicSoundId = draft.musicSoundId?.trim() ? draft.musicSoundId : null;
		musicGain = normalizeBedGain(draft.musicGain);
		musicLoop = draft.musicLoop !== false;
		clips = parseClips(draft.clips);
		clipMode = clips.length > 0;
		selectedClipId = clips[0]?.id ?? null;
		activeClipIndex = 0;
		if (clipMode) clipEnvelope();
		caption = draft.caption;
		altText = normalizeAltText(draft.altText) ?? '';
		sensitive = draft.sensitive;
		destinations = draft.destinations?.length ? [...draft.destinations] : [draft.destination];
		lookId = memeLookOf(draft.lookId);
		if (draft.mediaTransform) {
			zoom = Math.min(4, Math.max(1, draft.mediaTransform.scale || 1));
			pan = {
				x: Math.min(1, Math.max(-1, draft.mediaTransform.x || 0)),
				y: Math.min(1, Math.max(-1, draft.mediaTransform.y || 0))
			};
			persistFraming();
		}
		selectedId =
			draft.selectedId && overlays.some((o) => o.id === draft.selectedId)
				? draft.selectedId
				: (overlays[0]?.id ?? null);
		if (
			media ||
			overlays.length ||
			imageLayers.length ||
			drawingGroups.length ||
			sfxCues.length ||
			fxWindows.length ||
			speedWindows.length ||
			zoomWindows.length ||
			caption.trim()
		) {
			toasts.info(
				media ? 'Recovered your last draft' : 'Recovered your captions — pick the source again',
				4000
			);
			haptic(15);
		}
	}

	/** Stage a sound cue at the current playhead (media time). */
	/** `checkpoint` is set by the sound pad (one undo step per tap); handoff
	 *  seeding stays outside history, like the rest of a freshly loaded project. */
	function addSfxCue(sfx: MemeSfxId, { checkpoint = false } = {}) {
		if (sfxCues.length >= MAX_SFX_CUES) {
			toasts.error(`Sound cues cap out at ${MAX_SFX_CUES}`);
			return;
		}
		const atMs = playheadMs();
		const cue = normalizeSfxCue({ sfx, atMs, gain: 1 });
		if (!cue) return;
		if (checkpoint) snapshot();
		sfxCues = [...sfxCues, cue];
	}

	function removeSfxCue(id: string) {
		if (!sfxCues.some((c) => c.id === id)) return;
		snapshot();
		sfxCues = sfxCues.filter((c) => c.id !== id);
	}

	/** Import a device audio file into the shared sound library (desktop
	 *  `soundIO.importFile` parity: size gate, duration probe, toasts). */
	let soundImportInput = $state<HTMLInputElement | null>(null);
	function importSoundFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		void soundIO.importFile(input.files?.[0] ?? null);
		input.value = ''; // let the same file re-import later
	}

	/* Frame-FX windows (shared fx-track model, burned into every export):
	 * tap an effect to start a 600ms window at the playhead — the same
	 * addFxWindow the desktop FX picker runs. */
	function playheadMs(): number {
		// GIFs share the timeline clock too — a scrubbed GIF parks the playhead
		// exactly like video, so windows/cues stamp where the creator sees them.
		return mediaKind === 'video' || gif ? Math.round(currentTime * 1000) : 0;
	}

	function addFxWindow(fx: FrameFxId) {
		if (fxWindows.length >= MAX_FX_WINDOWS) {
			toasts.error(`FX cap out at ${MAX_FX_WINDOWS} windows`);
			return;
		}
		const atMs = playheadMs();
		snapshot();
		fxWindows = normalizeFxWindows([
			...fxWindows,
			{ fx, startMs: atMs, endMs: atMs + 600, intensity: DEFAULT_FX_INTENSITY }
		]);
		haptic();
	}

	function removeFxWindow(index: number) {
		if (!fxWindows[index]) return;
		snapshot();
		fxWindows = fxWindows.filter((_, i) => i !== index);
	}

	function patchFxIntensity(index: number, intensity: number) {
		const rows = [...fxWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, intensity };
		fxWindows = rows;
	}

	/* Zoom punches + speed ramps (the remix wire's z/s tracks): windows burn
	 * into every video/gif export and now have an editor — add at the
	 * playhead, tune, delete. Mirrors the desktop pickers' defaults. */
	function addZoomWindow() {
		if (zoomWindows.length >= MAX_ZOOM_WINDOWS) {
			toasts.error(`Zoom punches cap out at ${MAX_ZOOM_WINDOWS}`);
			return;
		}
		const atMs = playheadMs();
		snapshot();
		zoomWindows = normalizeZoomWindows([
			...zoomWindows,
			{ startMs: atMs, endMs: atMs + 1500, factor: 2, cx: 0.5, cy: 0.5 }
		]);
		haptic();
	}

	function removeZoomWindow(index: number) {
		if (!zoomWindows[index]) return;
		snapshot();
		zoomWindows = zoomWindows.filter((_, i) => i !== index);
	}

	function patchZoomFactor(index: number, factor: number) {
		const rows = [...zoomWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, factor };
		zoomWindows = rows;
	}

	function addSpeedWindow() {
		if (speedWindows.length >= MAX_SPEED_WINDOWS) {
			toasts.error(`Speed ramps cap out at ${MAX_SPEED_WINDOWS}`);
			return;
		}
		const atMs = playheadMs();
		snapshot();
		speedWindows = normalizeSpeedWindows([
			...speedWindows,
			{ startMs: atMs, endMs: atMs + 1000, rate: 2 }
		]);
		haptic();
	}

	function removeSpeedWindow(index: number) {
		if (!speedWindows[index]) return;
		snapshot();
		speedWindows = speedWindows.filter((_, i) => i !== index);
	}

	function patchSpeedRate(index: number, rate: number) {
		const rows = [...speedWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, rate };
		speedWindows = rows;
	}

	/** Audition a synth sound (same render path as the desktop studio). */
	/** Untrimmed length of a cue's sound (synth recipe or library file). */
	function cueNaturalSec(cue: MemeSfxCue): number {
		if (cue.sfx === CUSTOM_SOUND_KEY) {
			return soundLibrary.list.find((sound) => sound.id === cue.soundId)?.durationSec ?? 0;
		}
		return SFX_DURATIONS[cue.sfx as MemeSfxId] ?? 0;
	}

	/** In/out trim from the waveform editor (desktop `setSfxCueTrim` parity). */
	function setCueTrim(
		id: string,
		trim: { offsetMs: number | null; durationMs: number | null }
	): void {
		sfxCues = sfxCues.map((cue) => {
			if (cue.id !== id) return cue;
			const next = { ...cue };
			if (trim.offsetMs === null) delete next.offsetMs;
			else next.offsetMs = Math.max(0, Math.round(trim.offsetMs));
			if (trim.durationMs === null) delete next.durationMs;
			else next.durationMs = Math.max(50, Math.round(trim.durationMs));
			return next;
		});
		haptic();
	}

	/** Per-cue level (0–1) — mobile parity with the desktop ±25% stepper, and
	 *  the value the export mix multiplies the sound by. */
	function setCueGain(id: string, gain: number): void {
		const next = Math.min(1, Math.max(0, Math.round(gain * 100) / 100));
		sfxCues = sfxCues.map((cue) => (cue.id === id ? { ...cue, gain: next } : cue));
	}

	/** Audition a cue exactly as it will play — in-point, cut length AND level,
	 *  because previewing at full gain while the export applies `cue.gain`
	 *  makes placement feel arbitrary. */
	function previewCueSound(cue: MemeSfxCue): void {
		const limitSec = cue.durationMs ? cue.durationMs / 1000 : undefined;
		const gain = cue.gain ?? 1;
		if (cue.sfx !== CUSTOM_SOUND_KEY) {
			void (async () => {
				const { renderSfxTrack, scheduleSfx, SFX_RECIPES } = await import('$lib/meme/sfx');
				const offsetSec = (cue.offsetMs ?? 0) / 1000;
				const naturalSec = SFX_RECIPES[cue.sfx as MemeSfxId]?.duration ?? 0;
				const playSec = limitSec ?? Math.max(0.05, naturalSec - offsetSec);
				const OfflineCtx = window.OfflineAudioContext;
				if (!OfflineCtx) return;
				const schedule = scheduleSfx(
					[
						{
							id: 'preview',
							sfx: cue.sfx,
							atMs: 0,
							gain,
							...(offsetSec > 0 ? { offsetMs: Math.round(offsetSec * 1000) } : {}),
							...(limitSec ? { durationMs: Math.round(limitSec * 1000) } : {})
						}
					],
					playSec + 0.25
				);
				const buffer = await renderSfxTrack(schedule, playSec + 0.25, OfflineCtx);
				const AudioCtx = window.AudioContext;
				if (!AudioCtx) return;
				const ctx = new AudioCtx();
				const source = ctx.createBufferSource();
				source.buffer = buffer;
				source.connect(ctx.destination);
				source.start();
				source.onended = () => void ctx.close().catch(() => undefined);
			})();
			return;
		}
		const sound = soundLibrary.list.find((item) => item.id === cue.soundId);
		if (sound) void soundIO.preview(sound, limitSec, (cue.offsetMs ?? 0) / 1000, gain);
	}

	function previewSfx(sfx: MemeSfxId) {
		void (async () => {
			const { renderSfxTrack, scheduleSfx, SFX_RECIPES } = await import('$lib/meme/sfx');
			const dur = SFX_RECIPES[sfx].duration + 0.25;
			const OfflineCtx = window.OfflineAudioContext;
			if (!OfflineCtx) return;
			const schedule = scheduleSfx([{ id: 'preview', sfx, atMs: 0, gain: 1 }], dur);
			const buffer = await renderSfxTrack(schedule, dur, OfflineCtx);
			const AudioCtx = window.AudioContext;
			if (!AudioCtx) return;
			const ctx = new AudioCtx();
			const source = ctx.createBufferSource();
			source.buffer = buffer;
			source.connect(ctx.destination);
			source.start();
			source.onended = () => void ctx.close().catch(() => undefined);
		})();
	}

	/* ------------------------------------------------------------------ *
	 * Undo + overlay mutations
	 * ------------------------------------------------------------------ */

	function captureState(): UndoState {
		return {
			overlays: overlays.map((o) => ({ ...o })),
			imageLayers: imageLayers.map((l) => ({ ...l })),
			sfxCues: sfxCues.map((c) => ({ ...c })),
			fxWindows: fxWindows.map((w) => ({ ...w })),
			speedWindows: speedWindows.map((w) => ({ ...w })),
			zoomWindows: zoomWindows.map((w) => ({ ...w })),
			trimStart,
			trimEnd,
			playbackRate,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId,
			musicGain,
			musicLoop,
			clips: clips.map((clip) => ({ ...clip })),
			clipMode,
			selectedClipId,
			caption
		};
	}

	function applyState(state: UndoState): void {
		overlays = state.overlays.map((o) => ({ ...o }));
		imageLayers = state.imageLayers.map((l) => ({ ...l }));
		sfxCues = state.sfxCues.map((c) => ({ ...c }));
		fxWindows = state.fxWindows.map((w) => ({ ...w }));
		speedWindows = state.speedWindows.map((w) => ({ ...w }));
		zoomWindows = state.zoomWindows.map((w) => ({ ...w }));
		trimStart = state.trimStart;
		trimEnd = state.trimEnd;
		playbackRate = state.playbackRate;
		lookId = state.lookId;
		lookIntensity = state.lookIntensity ?? 1;
		adjust = normalizeAdjust(state.adjust);
		musicSoundId = state.musicSoundId ?? null;
		musicGain = normalizeBedGain(state.musicGain);
		musicLoop = state.musicLoop !== false;
		clips = state.clips.map((clip) => ({ ...clip }));
		clipMode = state.clipMode;
		selectedClipId = state.selectedClipId;
		caption = state.caption ?? '';
		activeClipIndex = Math.min(activeClipIndex, Math.max(0, clips.length - 1));
		// A restored window can land behind the playhead; the timeupdate loop
		// would snap it back mid-playback, so do it here instead.
		if (
			videoEl &&
			(videoEl.currentTime < trimStart || videoEl.currentTime >= (trimEnd ?? Infinity))
		) {
			videoEl.currentTime = trimStart;
			currentTime = trimStart;
		}
		selectedId = null;
		selectedLayerId = null;
	}

	function pushUndo(state: UndoState) {
		undoStack.push(state);
		if (undoStack.length > 50) undoStack.shift();
		redoStack.length = 0; // a new edit forks history
		undoDepth = undoStack.length;
		redoDepth = 0;
	}

	function snapshot() {
		pushUndo(captureState());
	}

	/** Same-state check for gesture (slider drag) checkpoints. */
	function sameState(a: UndoState, b: UndoState): boolean {
		return JSON.stringify(a) === JSON.stringify(b);
	}

	/** Range inputs mutate on every `input` tick; bank the pre-drag state on
	 *  pointer-down and push it on change, so one drag = one undo step. */
	let gestureOrigin: UndoState | null = null;
	function beginGesture(): void {
		gestureOrigin ??= captureState();
	}
	function endGesture(): void {
		const origin = gestureOrigin;
		gestureOrigin = null;
		if (!origin) return;
		if (sameState(origin, captureState())) return;
		pushUndo(origin);
	}

	/* ------------------------------------------------------------------ *
	 * Studio AI host (mobile parity)
	 * ------------------------------------------------------------------ */

	/** Captions from an unapplied proposal — ghost-rendered, never exported. */
	let aiPreviewOverlays = $state<MemeTextOverlay[]>([]);

	function aiHash(parts: unknown): string {
		const text = JSON.stringify(parts);
		let hash = 5381;
		for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
		return (hash >>> 0).toString(36);
	}

	function aiSnapshot(): StudioSnapshot {
		const captions = overlays.map((overlay) => ({
			id: overlay.id,
			text: overlay.text,
			x: overlay.x,
			y: overlay.y,
			size: overlay.size,
			color: overlay.color,
			font: overlay.font,
			caps: overlay.caps,
			stroke: overlay.stroke,
			bar: overlay.bar,
			...(overlay.startMs !== undefined ? { startMs: overlay.startMs } : {}),
			...(overlay.endMs !== undefined ? { endMs: overlay.endMs } : {})
		}));
		return {
			mediaKind,
			durationSec: duration,
			artboard: artboardId,
			look: `${lookIntensity === 1 ? lookId : `${lookId}@${Math.round(lookIntensity * 100)}%`}${isNeutralAdjust(adjust) ? '' : ` (adjust ${Math.round(adjust.brightness * 100)}/${Math.round(adjust.contrast * 100)}/${Math.round(adjust.saturation * 100)})`}`,
			trim: { startSec: trimStart, endSec: trimEnd ?? duration },
			playbackRate,
			captions,
			counts: {
				sfx: sfxCues.length,
				zoom: zoomWindows.length,
				fx: fxWindows.length,
				speed: speedWindows.length,
				layers: imageLayers.length,
				drawings: drawingGroups.length
			},
			// Mobile has no template catalog UI; desktop-only tool stays empty.
			templates: [],
			captionLimit: MAX_OVERLAYS,
			post: {
				caption,
				hashtags: hashtagsOf(caption),
				limit: POST_CAPTION_LIMIT
			},
			hash: aiHash([
				mediaKind,
				Math.round(duration * 10),
				trimStart,
				trimEnd,
				lookId,
				playbackRate,
				captions,
				zoomWindows.length,
				sfxCues.length,
				// A clip edit changes the export — stale proposals must expire.
				clipMode ? clips.map((clip) => [clip.startSec, clip.endSec]) : null
			])
		};
	}

	/** Compact project summary for the assistant (no media bytes). */
	function aiContext(): string {
		const lines = [
			`media: ${mediaKind ?? 'none'}`,
			`duration: ${duration.toFixed(1)}s`,
			`artboard: ${artboardId}`,
			`look: ${lookId}`,
			`trim: ${trimStart.toFixed(1)}s-${(trimEnd ?? duration).toFixed(1)}s`,
			`playback: ${playbackRate}x`,
			`captions: ${overlays.length}/${MAX_OVERLAYS}`
		];
		for (const overlay of overlays) {
			const window =
				overlay.startMs !== undefined
					? ` @${(overlay.startMs / 1000).toFixed(1)}-${((overlay.endMs ?? overlay.startMs) / 1000).toFixed(1)}s`
					: '';
			lines.push(
				`- "${overlay.text.slice(0, 80)}" pos(${overlay.x.toFixed(2)},${overlay.y.toFixed(2)}) size=${overlay.size.toFixed(2)} ${overlay.font}${overlay.caps ? ' caps' : ''}${window}`
			);
		}
		lines.push(
			`tracks: ${sfxCues.length} sfx, ${zoomWindows.length} zoom, ${fxWindows.length} fx, ${speedWindows.length} speed, ${imageLayers.length} image layers`
		);
		if (caption.trim()) {
			lines.push(
				`post caption (${caption.length}/${POST_CAPTION_LIMIT}): "${caption.slice(0, 300)}"`
			);
			const tags = hashtagsOf(caption);
			if (tags.length) lines.push(`post hashtags: ${tags.map((tag) => `#${tag}`).join(' ')}`);
		}
		return lines.join('\n');
	}

	/** Apply one approved batch as a single mobile undo step. */
	function applyAiBatch(batch: StudioProposalBatch): ApplyResult {
		let changed = false;
		let firstNewId: string | null = null;
		let staleCaption = false;
		// Mobile history is snapshot-before-edit (not debounced like desktop).
		snapshot();

		for (const change of batch.changes) {
			if (change.op === 'add-captions') {
				const room = Math.max(0, MAX_OVERLAYS - overlays.length);
				const take = change.captions
					.slice(0, room)
					.map((overlay) => ({ ...overlay, id: crypto.randomUUID() }));
				if (!take.length) continue;
				overlays = [...overlays, ...take];
				firstNewId ??= take[0].id;
				changed = true;
			} else if (change.op === 'set-captions') {
				const next = change.captions
					.slice(0, MAX_OVERLAYS)
					.map((overlay) => ({ ...overlay, id: crypto.randomUUID() }));
				overlays = next;
				firstNewId = next[0]?.id ?? null;
				changed = true;
			} else if (change.op === 'update-caption') {
				let hit = false;
				overlays = overlays.map((overlay) => {
					if (overlay.id !== change.id) return overlay;
					const normalized = normalizeOverlay({ ...overlay, ...change.patch });
					if (!normalized) return overlay;
					hit = true;
					return normalized;
				});
				changed = changed || hit;
			} else if (change.op === 'remove-captions') {
				const ids = new Set(change.ids);
				const next = overlays.filter((overlay) => !ids.has(overlay.id));
				if (next.length !== overlays.length) {
					overlays = next;
					changed = true;
				}
			} else if (change.op === 'post-caption') {
				// Keep newer typing: the proposal carries the draft it was built from.
				if (caption.trim() !== change.base.trim()) {
					staleCaption = true;
					continue;
				}
				if (caption === change.text) continue;
				caption = change.text;
				changed = true;
			} else if (change.op === 'trim') {
				const start = Math.max(0, Math.min(change.startSec, Math.max(0, duration - 0.5)));
				const end = Math.max(start + 0.5, Math.min(change.endSec, duration));
				trimStart = start;
				trimEnd = end;
				// Clip mode exports the list, not the window — collapse it to the
				// approved window so the edit isn't silently ignored.
				if (clipMode && clips.length) {
					const merged = makeVideoClip(start, end);
					if (merged) {
						clips = [merged];
						selectedClipId = merged.id;
						activeClipIndex = 0;
					}
				}
				if (change.playbackRate) {
					playbackRate = Math.min(3, Math.max(0.25, change.playbackRate));
				}
				changed = true;
			} else if (change.op === 'look') {
				lookId = change.lookId;
				changed = true;
			} else if (change.op === 'zoom') {
				const next = normalizeZoomWindows([...zoomWindows, ...change.windows]);
				if (next.length !== zoomWindows.length) {
					zoomWindows = next;
					changed = true;
				}
			}
		}

		aiPreviewOverlays = [];
		if (!changed) {
			// Nothing landed: drop the snapshot we just pushed.
			undoStack.pop();
			undoDepth = undoStack.length;
			return {
				ok: false,
				reason: staleCaption
					? 'The post caption changed since this suggestion was made.'
					: 'There was nothing to change.'
			};
		}
		if (firstNewId) selectedId = firstNewId;
		aiAssisted = true;
		toasts.success(`${batch.title} — undo with the ↶ button`, 3000);
		return { ok: true };
	}

	function aiPreviewCaptions(batch: StudioProposalBatch): MemeTextOverlay[] {
		const rows: MemeTextOverlay[] = [];
		for (const change of batch.changes) {
			if (change.op === 'add-captions' || change.op === 'set-captions') {
				rows.push(...change.captions);
			}
		}
		return rows.slice(0, MAX_OVERLAYS);
	}

	/** Small JPEG of the current frame (media scope only). */
	async function aiCaptureFrame(maxSide = 512): Promise<string | null> {
		let bitmap: ImageBitmap | null = null;
		try {
			if (mediaKind === 'video' && videoEl) {
				const blob = await grabVideoFrame(videoEl, currentTime);
				bitmap = await createImageBitmap(blob);
			} else if (mediaUrl) {
				const response = await fetch(mediaUrl);
				if (!response.ok) return null;
				bitmap = await createImageBitmap(await response.blob());
			}
			if (!bitmap) return null;
			return bitmapToJpegDataUrl(bitmap, maxSide);
		} catch {
			return null;
		} finally {
			bitmap?.close();
		}
	}

	/** Mono WAV clip of the source audio (audio scope only). */
	async function aiExtractAudio() {
		if (!mediaUrl) return null;
		try {
			const response = await fetch(mediaUrl);
			if (!response.ok) return null;
			return await audioBlobToClip(await response.blob());
		} catch {
			return null;
		}
	}

	const aiHost: MemeToolHost = {
		snapshot: aiSnapshot,
		applyBatch: applyAiBatch,
		previewBatch: (batch) => {
			aiPreviewOverlays = aiPreviewCaptions(batch);
		},
		clearPreview: () => {
			aiPreviewOverlays = [];
		},
		captureFrame: aiCaptureFrame,
		extractAudioClip: aiExtractAudio
	};

	function undo() {
		const prev = undoStack.pop();
		if (!prev) return;
		redoStack.push(captureState());
		applyState(prev);
		undoDepth = undoStack.length;
		redoDepth = redoStack.length;
		haptic();
	}

	function redo() {
		const next = redoStack.pop();
		if (!next) return;
		undoStack.push(captureState());
		applyState(next);
		undoDepth = undoStack.length;
		redoDepth = redoStack.length;
		haptic();
	}

	/** Patch one overlay (style sheet / drag commit path). */
	function patchOverlay(id: string, patch: Partial<MemeTextOverlay>) {
		overlays = overlays.map((o) => (o.id === id ? { ...o, ...patch } : o));
	}

	/** Duplicate an overlay (desktop `onDuplicateLayer` parity): the copy
	 *  lands nudged down-right so both stay grabbable, selected + opened. */
	function duplicateOverlay(id: string) {
		const src = overlays.find((o) => o.id === id);
		if (!src) return;
		if (overlays.length >= 12) {
			toasts.error('Text overlays cap out at 12');
			return;
		}
		snapshot();
		const copy: MemeTextOverlay = {
			...src,
			id: crypto.randomUUID(),
			x: Math.min(0.95, src.x + 0.04),
			y: Math.min(0.95, src.y + 0.05)
		};
		overlays = [...overlays, copy];
		selectedId = copy.id;
		openEdit(copy.id);
	}

	function addMemePair() {
		const top = memeTop.trim();
		const bottom = memeBottom.trim();
		if (!top && !bottom) return;
		snapshot();
		const added: MemeTextOverlay[] = [];
		if (top)
			added.push(
				makeOverlay({ text: top, y: 0.14, size: 0.1, font: memeFont, caps: true, stroke: true })
			);
		if (bottom)
			added.push(
				makeOverlay({ text: bottom, y: 0.86, size: 0.1, font: memeFont, caps: true, stroke: true })
			);
		overlays = [...overlays, ...added];
		selectedId = added[added.length - 1]?.id ?? null;
		memeTop = '';
		memeBottom = '';
		closeSheet();
		haptic();
	}

	function addFreeText() {
		const text = freeText.trim();
		if (!text) return;
		snapshot();
		const added = makeOverlay({
			text,
			y: 0.5,
			size: 0.08,
			font: 'sans',
			caps: false,
			stroke: true
		});
		overlays = [...overlays, added];
		selectedId = added.id;
		freeText = '';
		closeSheet();
		haptic();
	}

	let stickerQuery = $state('');
	const stickerResults = $derived(searchStickers(stickerQuery));

	/** Recents are shared with the desktop hub — same store, same picks. */
	function addRecentImage(url: string): void {
		if (imageLayers.length >= 24) {
			toasts.warning('Sticker layers cap out at 24');
			return;
		}
		snapshot();
		const layer = makeImageOverlay(url, 1, { index: imageLayers.length });
		if (!layer) return;
		imageLayers = [...imageLayers, layer];
		selectedLayerId = layer.id;
		selectedId = null;
		void cacheLayerBitmap(url);
		haptic();
	}

	function useRecent(
		entry: { kind: 'glyph'; value: string } | { kind: 'image'; url: string; name: string }
	): void {
		if (entry.kind === 'glyph') {
			stickerRecents.record({ kind: 'glyph', value: entry.value });
			addSticker(entry.value);
			return;
		}
		stickerRecents.record(entry);
		addRecentImage(entry.url);
	}

	function pickGlyph(emoji: string): void {
		stickerRecents.record({ kind: 'glyph', value: emoji });
		addSticker(emoji);
	}

	function pickBuddy(figure: BuddyFigure): void {
		stickerRecents.record({ kind: 'image', url: figure.src, name: figure.label });
		addBuddyLayer(figure);
	}

	function pickGif(gif: GifChoice): void {
		stickerRecents.record({ kind: 'image', url: gif.url, name: gif.title ?? 'gif' });
		addGifLayer(gif);
	}

	function addSticker(emoji: string) {
		snapshot();
		const added = makeSticker(emoji, { index: overlays.length });
		overlays = [...overlays, added];
		selectedId = added.id;
		closeSheet();
		haptic();
	}

	function removeOverlay(id: string) {
		snapshot();
		overlays = overlays.filter((o) => o.id !== id);
		if (selectedId === id) selectedId = null;
		haptic();
	}

	/* ------------------------------------------------------------------ *
	 * Draggable overlays (pointer events, normalized 0–1 coords — same
	 * model as MemeTextOverlay so Phase 2 can feed the export pipeline)
	 * ------------------------------------------------------------------ */

	let drag: {
		id: string;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
		moved: boolean;
	} | null = null;

	/* Two-finger pinch ON an overlay scales its `size` (schema parity: the
	 * overlay model has no rotation, so the gesture never invents one). */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- pointer bookkeeping
	const overlayPointers = new Map<number, { x: number; y: number }>();
	let overlayPinch: { id: string; baseDist: number; baseSize: number } | null = null;

	const clamp01 = (v: number) => Math.min(0.98, Math.max(0.02, v));

	// ---- multi-select (tap-to-toggle) ------------------------------------------
	/** Select mode turns stage taps into membership toggles (no drag/edit). */
	let selectMode = $state(false);
	let multiOverlayIds = $state<string[]>([]);
	let multiLayerIds = $state<string[]>([]);
	const multiCount = $derived(multiOverlayIds.length + multiLayerIds.length);

	function toggleSelectMode(): void {
		selectMode = !selectMode;
		multiOverlayIds = [];
		multiLayerIds = [];
		if (selectMode) {
			selectedId = null;
			selectedLayerId = null;
		}
		haptic();
	}

	function toggleMultiOverlay(id: string): void {
		multiOverlayIds = multiOverlayIds.includes(id)
			? multiOverlayIds.filter((item) => item !== id)
			: [...multiOverlayIds, id];
		haptic();
	}

	function toggleMultiLayer(id: string): void {
		multiLayerIds = multiLayerIds.includes(id)
			? multiLayerIds.filter((item) => item !== id)
			: [...multiLayerIds, id];
		haptic();
	}

	function isMultiSelected(kind: 'overlay' | 'layer', id: string): boolean {
		return (kind === 'overlay' ? multiOverlayIds : multiLayerIds).includes(id);
	}

	/** Duplicate the selection with one undo checkpoint; clones stay selected. */
	function duplicateMultiSelection(): void {
		if (!multiCount) return;
		snapshot();
		const clones: string[] = [];
		const copies: MemeTextOverlay[] = [];
		for (const overlay of overlays) {
			if (!multiOverlayIds.includes(overlay.id)) continue;
			const { id: _drop, ...rest } = overlay;
			void _drop;
			const copy = makeOverlay({
				...rest,
				x: clamp01(overlay.x + 0.03),
				y: clamp01(overlay.y + 0.03)
			});
			copies.push(copy);
			clones.push(copy.id);
		}
		if (copies.length) overlays = [...overlays, ...copies];
		for (const id of multiLayerIds) duplicateLayer(id);
		multiOverlayIds = clones;
		multiLayerIds = [];
		haptic();
	}

	function deleteMultiSelection(): void {
		if (!multiCount) return;
		snapshot();
		if (multiOverlayIds.length) {
			overlays = overlays.filter((overlay) => !multiOverlayIds.includes(overlay.id));
		}
		for (const id of multiLayerIds) removeLayer(id);
		multiOverlayIds = [];
		multiLayerIds = [];
		selectMode = false;
		haptic();
	}
	const clampSize = (v: number) => Math.min(0.3, Math.max(0.02, v));

	function overlayPointerDist(): number {
		const pts = [...overlayPointers.values()];
		return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
	}

	function onOverlayPointerDown(event: PointerEvent, overlay: MemeTextOverlay) {
		if ((event.target as HTMLElement).closest('button')) return;
		if (selectMode) {
			event.preventDefault();
			toggleMultiOverlay(overlay.id);
			return;
		}
		selectedId = overlay.id;
		overlayPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (overlayPointers.size === 2) {
			// Pinch begins: one undo step banks the whole gesture.
			snapshot();
			drag = null;
			overlayPinch = { id: overlay.id, baseDist: overlayPointerDist(), baseSize: overlay.size };
			haptic();
			return;
		}
		if (overlayPointers.size > 2) return;
		drag = {
			id: overlay.id,
			startX: event.clientX,
			startY: event.clientY,
			originX: overlay.x,
			originY: overlay.y,
			moved: false
		};
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function onOverlayPointerMove(event: PointerEvent) {
		if (overlayPointers.has(event.pointerId))
			overlayPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (overlayPinch) {
			if (overlayPointers.size < 2) return;
			const scale = overlayPointerDist() / Math.max(1, overlayPinch.baseDist);
			patchOverlay(overlayPinch.id, { size: clampSize(overlayPinch.baseSize * scale) });
			return;
		}
		if (!drag) return;
		const dx = event.clientX - drag.startX;
		const dy = event.clientY - drag.startY;
		if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true;
		if (!drag.moved) return;
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect) return;
		const nx = clamp01(drag.originX + dx / rect.width);
		const ny = clamp01(drag.originY + dy / rect.height);
		const id = drag.id;
		overlays = overlays.map((o) => (o.id === id ? { ...o, x: nx, y: ny } : o));
	}

	function onOverlayPointerUp(event: PointerEvent) {
		if (selectMode) return;
		overlayPointers.delete(event.pointerId);
		if (overlayPinch) {
			// No accidental tap-to-edit after a pinch gesture.
			if (overlayPointers.size < 2) overlayPinch = null;
			return;
		}
		const d = drag;
		drag = null;
		// A second tap on the already-selected overlay opens its style sheet.
		if (d && !d.moved && selectedId === d.id) openEdit(d.id);
	}

	/* Sticker-layer pointer handling: the same grammar as text overlays —
	 * one finger drags, two fingers pinch-scale (size is stage-height ·
	 * 0.05–0.9), tap selects. */
	let layerDrag: {
		id: string;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
		moved: boolean;
	} | null = null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- pointer bookkeeping
	const layerPointers = new Map<number, { x: number; y: number }>();
	let layerPinch: { id: string; baseDist: number; baseSize: number } | null = null;

	function layerPointerDist(): number {
		const pts = [...layerPointers.values()];
		return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
	}

	function onLayerPointerDown(event: PointerEvent, layer: MemeImageOverlay) {
		if (selectMode) {
			event.preventDefault();
			toggleMultiLayer(layer.id);
			return;
		}
		selectedLayerId = layer.id;
		selectedId = null;
		layerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (layerPointers.size === 2) {
			layerDrag = null;
			layerPinch = { id: layer.id, baseDist: layerPointerDist(), baseSize: layer.size };
			haptic();
			return;
		}
		if (layerPointers.size > 2) return;
		layerDrag = {
			id: layer.id,
			startX: event.clientX,
			startY: event.clientY,
			originX: layer.x,
			originY: layer.y,
			moved: false
		};
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function onLayerPointerMove(event: PointerEvent) {
		if (layerPointers.has(event.pointerId))
			layerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (layerPinch) {
			if (layerPointers.size < 2) return;
			const scale = layerPointerDist() / Math.max(1, layerPinch.baseDist);
			patchLayer(layerPinch.id, {
				size: Math.min(0.9, Math.max(0.05, layerPinch.baseSize * scale))
			});
			return;
		}
		if (!layerDrag) return;
		const dx = event.clientX - layerDrag.startX;
		const dy = event.clientY - layerDrag.startY;
		if (Math.abs(dx) > 5 || Math.abs(dy) > 5) layerDrag.moved = true;
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect) return;
		const nx = clamp01(layerDrag.originX + dx / rect.width);
		const ny = clamp01(layerDrag.originY + dy / rect.height);
		patchLayer(layerDrag.id, { x: nx, y: ny });
	}

	function onLayerPointerUp(event: PointerEvent) {
		if (selectMode) return;
		layerPointers.delete(event.pointerId);
		if (layerPinch) {
			if (layerPointers.size < 2) layerPinch = null;
			return;
		}
		const d = layerDrag;
		layerDrag = null;
		// A second tap on the already-selected sticker opens its style sheet
		// (the same grammar as text overlays).
		if (d && !d.moved && selectedLayerId === d.id) openLayerEdit(d.id);
	}

	/* ------------------------------------------------------------------ *
	 * Media pick + video playback
	 * ------------------------------------------------------------------ */

	function pickMedia() {
		fileInputEl?.click();
	}

	function onFilePicked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const picked = [...(input.files ?? [])].filter(
			(f) => f.type.startsWith('video/') || f.type.startsWith('image/')
		);
		input.value = '';
		if (!picked.length) return;
		// Multi-pick = mass production: the first file stages when the canvas
		// is empty, the rest line up in the batch queue (each post loads the
		// next — the loop /studio advertises).
		if (!mediaUrl) {
			const [first, ...rest] = picked;
			queueFiles(rest);
			if (rest.length) toasts.info(`${rest.length} more queued — each post loads the next`);
			if (first) stageMediaFile(first, { fresh: true });
			return;
		}
		queueFiles(picked);
		toasts.info(`${picked.length} queued — each post loads the next`);
	}

	/** Stage media fresh: media-bound settings reset (mode derives from the
	 *  kind), while the caption layout + cues + drawings stay — normalized
	 *  coordinates make them media-agnostic, which is the batch loop's point. */
	function stageMediaFile(file: File, opts: { fresh?: boolean } = {}) {
		setMediaFile(file);
		// These belong to the previous clip — cleared on ANY swap (desktop's
		// acceptFile does the same: poster/trim/length die with the old media).
		trimStart = 0;
		trimEnd = null;
		playbackRate = 1;
		selectedId = null;
		blankBg = null;
		if (opts.fresh) {
			// A device pick starts a new meme: matching toolbar (video → Video,
			// .gif → GIF) + a clean look/tracks/lineage. Swaps (queue advance,
			// GIF library, background color) KEEP the creative state — desktop's
			// keepRemix/keepLayout semantics, the caption-once loop's point.
			if (file.type.startsWith('video/')) setMode('video');
			else if (file.type === 'image/gif') setMode('gif');
			else setMode('image');
			lookId = 'none';
			adjust = { ...DEFAULT_ADJUST };
			musicSoundId = null;
			musicGain = DEFAULT_BED_GAIN;
			musicLoop = true;
			zoomWindows = [];
			fxWindows = [];
			speedWindows = [];
			remixSource = null;
			sourceCredit = '';
		}
	}

	/* Batch queue (mass production): the store owns the list mechanics; this
	 * shell owns staging side-effects and queue-strip thumbnails (blob URLs
	 * created on queue, revoked on stage/clear/unmount). */
	const batch = new MemeBatchQueue();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- blob URL cache
	const queueThumbUrls = new Map<number, string>();

	function queueFiles(files: File[]) {
		if (!files.length) return;
		batch.appendFiles(files);
		for (const item of batch.remainingItems) {
			if (item.file && !queueThumbUrls.has(item.id)) {
				try {
					queueThumbUrls.set(item.id, URL.createObjectURL(item.file));
				} catch {
					/* thumbnail is optional chrome */
				}
			}
		}
	}

	function revokeQueueThumb(id: number) {
		const url = queueThumbUrls.get(id);
		if (url) {
			URL.revokeObjectURL(url);
			queueThumbUrls.delete(id);
		}
	}

	function clearQueue() {
		for (const id of [...queueThumbUrls.keys()]) revokeQueueThumb(id);
		batch.clear();
	}

	/** Stage the next queued source (publish advance + Skip): per-item
	 *  captions land when set; local files stage directly. Returns false when
	 *  the queue ran dry. */
	/** Fetch a remote source (GIF library pick) into the stage File through
	 *  the shared fetcher (proxy retry + type/size gates) — the mobile twin
	 *  of the desktop's loadGifFromUrl. Progress rides the shared scrim. */
	async function stageGifFromUrl(url: string, label = 'GIF'): Promise<boolean> {
		if (remixLoading || draftLoading) return false;
		remixLoading = true;
		remixLoadPercent = 0;
		remixLoadLabel = label;
		try {
			const res = await fetchSourceFile(url, {
				label,
				accept: 'image',
				onProgress: (percent) => (remixLoadPercent = percent)
			});
			if (!res.ok || !res.file) throw new Error(res.error ?? `Could not load that ${label}`);
			stageMediaFile(res.file);
			setMode('gif'); // library picks land the GIF toolbar (creative state kept)
			return !!mediaUrl;
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : `Could not load that ${label}`);
			return false;
		} finally {
			remixLoading = false;
			remixLoadPercent = 0;
		}
	}

	/** GIF sheet pick mode: stage as the base media, or drop as sticker
	 *  LAYERS (Giphy stickers are transparent cut-outs that animate in the
	 *  preview and burn through the shared gifLayerPainter on export). */
	let gifPickAsLayer = $state(false);

	/** GIF library single pick: close the sheet, fetch, stage. */
	async function pickGifForStage(gif: GifChoice) {
		closeSheet();
		await stageGifFromUrl(gif.url, gif.title ?? 'GIF');
	}

	/** GIF library multi-pick: first pick stages when the canvas is empty,
	 *  the rest queue as URL items (desktop parity). */
	async function pickGifsForStage(gifs: GifChoice[]) {
		closeSheet();
		const [first, ...rest] = gifs;
		if (!first) return;
		batch.appendUrls(rest.map((g) => ({ url: g.url, label: g.title ?? 'GIF' })));
		if (rest.length) toasts.info(`${rest.length} queued — each post loads the next`);
		if (mediaUrl) return;
		await stageGifFromUrl(first.url, first.title ?? 'GIF');
	}

	/** Stage the next queued source (publish advance + Skip): per-item
	 *  captions land when set; local files stage directly, URL items fetch.
	 *  Returns false when the queue ran dry (a failed fetch tries the next
	 *  item — the queue never stalls). */
	async function stageNextQueued(): Promise<boolean> {
		for (;;) {
			const next = batch.take();
			if (!next) return false;
			revokeQueueThumb(next.id);
			if (next.file) {
				if (typeof next.caption === 'string') caption = next.caption;
				stageMediaFile(next.file);
				return !!mediaUrl;
			}
			if (next.url) {
				if (typeof next.caption === 'string') caption = next.caption;
				if (await stageGifFromUrl(next.url, next.label)) return true;
				continue;
			}
		}
	}

	/** Queue thumbnails must never outlive the shell. */
	$effect(() => {
		return () => {
			for (const url of queueThumbUrls.values()) URL.revokeObjectURL(url);
			queueThumbUrls.clear();
		};
	});

	/** Revoke our blob URL (and release the GIF decoder) on unmount. */
	$effect(() => {
		return () => {
			if (ownedUrl) URL.revokeObjectURL(ownedUrl);
			gif?.close();
		};
	});

	function togglePlay() {
		if (gif) {
			gifPlaying = !gifPlaying;
			return;
		}
		const video = videoEl;
		if (!video) return;
		if (video.paused) {
			// Desktop parity: start (or restart) at the window start so the
			// transport and the shaded window always agree. Clips: the first
			// clip of the sequence, not the envelope.
			const startSec = sequenceStartSec();
			const end =
				clipMode && clips.length
					? clips[clips.length - 1]!.endSec
					: (trimEnd ?? video.duration ?? 0);
			if (video.currentTime < startSec || video.currentTime >= end) {
				video.currentTime = startSec;
				activeClipIndex = 0;
			}
			// Autoplay policy (mobile): a muted autoplay element can still refuse
			// an unmuted play(); retry once muted so the preview never stalls.
			void video.play().catch(() =>
				video
					.play()
					.catch(() => undefined)
					.then(() => (video.muted = true))
			);
		} else video.pause();
	}

	// ---- preview sound: source audio + live cue firing (desktop parity) ----
	/** Sound toggle for the preview: unmutes the stage video AND fires every
	 *  cue the playhead crosses — the timeline sounds like the export. */
	let previewSoundOn = $state(false);
	/** Carry the clip's own audio into video exports. Off = the export keeps
	 *  only the sound cues' mix. */
	let includeSourceAudio = $state(true);
	/** Last playhead the cue scheduler saw (ms) — crossing windows only fire
	 *  on small forward deltas, so scrubs/seeks/media swaps never blip. */
	let lastCueFireMs = 0;

	function togglePreviewSound() {
		previewSoundOn = !previewSoundOn;
		if (videoEl) videoEl.muted = !previewSoundOn;
		if (previewSoundOn) {
			// A user gesture unlocked audio — retry the play if iOS stalled it.
			const video = videoEl;
			if (video && mediaKind === 'video' && video.paused && playing) {
				void video.play().catch(() => undefined);
			}
			lastCueFireMs = playheadMs();
			haptic();
		}
	}

	/** Keep the stage video's mute state glued to the toggle (covers mounts,
	 *  media swaps and the muted-by-default autoplay attribute). */
	$effect(() => {
		if (videoEl) videoEl.muted = !previewSoundOn;
	});

	/** Live cue firing: while previewing with sound on, each cue the playhead
	 *  crosses plays immediately — synth recipes render on the fly, custom
	 *  sounds come from the decoded library. A cue parked at 0 fires once when
	 *  playback starts (the export mix includes t=0 too). */
	$effect(() => {
		void playing; // re-check on transport changes
		void gifPlaying;
		const cur = playheadMs();
		if (!previewSoundOn) {
			lastCueFireMs = cur; // stay current so toggling on never back-fires
			return;
		}
		const prev = lastCueFireMs;
		lastCueFireMs = cur;
		const isPlaying = gif ? gifPlaying : playing;
		if (!isPlaying) return;
		const delta = cur - prev;
		if (delta <= 0 || delta > 600) return; // scrub/seek/loop-wrap guard
		for (const cue of sfxCues) {
			const crossed = cue.atMs > prev && cue.atMs <= cur;
			const startsNow = cue.atMs === 0 && prev === 0 && cur > 0;
			if (!crossed && !startsNow) continue;
			// Same path as the cue's audition button: in-point, cut length and
			// level all match what the export burns.
			previewCueSound(cue);
		}
	});

	/** The timeline shows for video (non-image modes) AND animated GIF bases. */
	// Mode-independent: staging a video while the URL pins fmt=image used to
	// hide the timeline + transport entirely (the fmt param sticks after any
	// sheet action) — the timeline shows for ANY media with a clock now;
	// the mode tabs purely switch the bottom toolbar.
	const timelineActive = $derived(mediaKind === 'video' || !!gif);

	/** Timeline scrubbing: drag anywhere on the strip to seek (the playhead
	 *  position drives cuts, FX windows and cue staging — desktop parity).
	 *  `touch-none` keeps the gesture from scrolling the page. */
	let scrubbing = false;

	function scrubTo(clientX: number, rect: DOMRect) {
		if (duration <= 0) return;
		const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
		if (gif) {
			currentTime = frac * duration; // the preview loop holds at the playhead
			return;
		}
		if (!videoEl) return;
		videoEl.currentTime = frac * duration;
		currentTime = videoEl.currentTime;
	}

	/** Seek the shared clock: video seeks the element; the GIF canvas loop
	 *  chases `currentTime` — one path for keys, nudges and stop. */
	function seekPlayhead(sec: number) {
		if (duration <= 0) return;
		const next = Math.min(duration, Math.max(0, sec));
		if (gif) {
			currentTime = next;
			return;
		}
		if (!videoEl) return;
		// Expert clips: a seek into a cut parks on the next played second so the
		// stage never sits on a frame the export would drop.
		const target = clipMode && clips.length ? snapOutOfGap(next) : next;
		videoEl.currentTime = target;
		currentTime = target;
	}

	/** Nearest played second at or after `sec` (clips are list-ordered, but a
	 *  seek should land on real footage, so the closest window wins). */
	function snapOutOfGap(sec: number): number {
		if (!clips.length) return sec;
		for (const clip of clips) {
			if (sec >= clip.startSec && sec <= clip.endSec) return sec;
		}
		let best = clips[0]!.startSec;
		let bestDelta = Infinity;
		for (const clip of clips) {
			const delta = Math.min(Math.abs(clip.startSec - sec), Math.abs(clip.endSec - sec));
			if (delta < bestDelta) {
				bestDelta = delta;
				best = clip.startSec <= sec && sec <= clip.endSec ? sec : clip.startSec;
			}
		}
		return best;
	}

	/** Where playback should start (and where Stop rewinds to). */
	function sequenceStartSec(): number {
		return clipMode && clips.length ? clips[0]!.startSec : trimStart;
	}

	/** ±0.5s nudge — park the playhead on the beat before dropping a sound
	 *  cue, FX window, zoom punch or speed ramp (they all stamp at it).
	 *  Playing GIFs pause first — the canvas clock would otherwise ignore
	 *  a seek while it advances. */
	function nudgePlayhead(deltaSec: number) {
		if (gif) gifPlaying = false;
		seekPlayhead(currentTime + deltaSec);
		haptic(10);
	}

	/** Frame jog: one press = one frame on the EXPORT grid (Settings → fps).
	 *  A reaction face is a single frame, so ±0.5s steps could never land on
	 *  it — this is the precision control the trim sheet's sliders lack. */
	function stepPlayheadFrames(delta: number) {
		if (gif) gifPlaying = false;
		seekPlayhead(stepFrames(currentTime, delta, exportSettings.fps));
		haptic(8);
	}

	/**
	 * Park the IN or OUT point at the playhead — the way an NLE trims, and far
	 * more precise than dragging a slider on a phone. The 0.5s floor stays
	 * because the render/cue paths assume a window long enough for one cue.
	 */
	function setTrimEdge(edge: 'start' | 'end') {
		if (duration <= 0 || clipMode) return;
		const at = snapToFrame(Math.min(duration, Math.max(0, currentTime)), exportSettings.fps);
		snapshot();
		if (edge === 'start') {
			trimStart = Math.min(at, (trimEnd ?? duration) - 0.5);
			if (videoEl) videoEl.currentTime = trimStart;
			toasts.info(`In point ${formatTimecode(trimStart, exportSettings.fps)}`);
		} else {
			trimEnd = Math.max(trimStart + 0.5, Math.min(duration, at));
			toasts.info(`Out point ${formatTimecode(trimEnd, exportSettings.fps)}`);
		}
		haptic();
	}

	/** Stop: pause + rewind to the window start (video) / 0 (GIF loop). */
	function stopPlayback() {
		if (gif) {
			gifPlaying = false;
			currentTime = 0;
		} else if (videoEl) {
			videoEl.pause();
			const startSec = sequenceStartSec();
			videoEl.currentTime = startSec;
			currentTime = startSec;
			if (clipMode) activeClipIndex = 0;
		}
		haptic(10);
	}

	function onTimelinePointerDown(event: PointerEvent) {
		if (duration <= 0) return;
		// Desktop parity: freeze the clock under the finger — a playing video
		// immediately fights a drag with seek-churn.
		if (!gif && videoEl) videoEl.pause();
		const track = event.currentTarget as HTMLElement;
		scrubbing = true;
		track.setPointerCapture(event.pointerId);
		scrubTo(event.clientX, track.getBoundingClientRect());
	}

	function onTimelinePointerMove(event: PointerEvent) {
		if (!scrubbing) return;
		scrubTo(event.clientX, (event.currentTarget as HTMLElement).getBoundingClientRect());
	}

	function onTimelinePointerUp() {
		scrubbing = false;
	}

	/** Keyboard scrub (±0.5s, shift = ±5s) — the slider role's a11y path
	 *  (works for video AND animated GIF bases via the shared seek). */
	function onTimelineKeydown(event: KeyboardEvent) {
		if (duration <= 0) return;
		const step = event.shiftKey ? 5 : 0.5;
		let next: number | null = null;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = currentTime - step;
		else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = currentTime + step;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = duration;
		if (next === null) return;
		event.preventDefault();
		seekPlayhead(next);
	}

	/** Keep one side of the video at the playhead — a true non-destructive
	 *  cut (the export burns the contiguous window, so this is exactly what
	 *  publishes; mirrors the desktop `cutVideoAtPlayhead`). */
	function cutAtPlayhead(keep: 'before' | 'after') {
		const dur = duration || 0;
		if (mediaKind !== 'video' || !dur) {
			toasts.info('Add a video to cut it');
			return;
		}
		if (clipMode && clips.length) {
			// The clip list is what exports — cut the sequence, not a window the
			// recorder no longer reads.
			const at = Math.max(0, Math.min(currentTime, dur));
			const next: VideoClip[] = [];
			for (const clip of clips) {
				if (clip.endSec <= at + 0.05) {
					if (keep === 'before') next.push(clip);
				} else if (clip.startSec >= at - 0.05) {
					if (keep === 'after') next.push(clip);
				} else {
					const trimmed = keep === 'before' ? { ...clip, endSec: at } : { ...clip, startSec: at };
					if (trimmed.endSec - trimmed.startSec >= 0.1) next.push(trimmed);
				}
			}
			if (!next.length) {
				toasts.info('Move the playhead inside the sequence before cutting');
				return;
			}
			snapshot();
			clips = next;
			selectedClipId = clips[0]?.id ?? null;
			activeClipIndex = 0;
			clipEnvelope();
			seekPlayhead(snapOutOfGap(at));
			toasts.success(`Kept the ${keep === 'before' ? 'start' : 'end'} of the video`);
			haptic();
			return;
		}
		const at = Math.max(0, Math.min(currentTime, dur));
		const start = trimStart;
		const end = trimEnd ?? dur;
		if (at <= start + 0.1 || at >= end - 0.1) {
			toasts.info('Move the playhead inside the window before cutting');
			return;
		}
		snapshot();
		if (keep === 'before') trimEnd = at;
		else trimStart = at;
		toasts.success(`Kept the ${keep === 'before' ? 'start' : 'end'} of the video`);
		haptic();
	}

	/* ---- expert clips (split / delete / reorder) ----------------------------
	 * The mobile playhead stays on the SOURCE clock; the clip list is the edit
	 * list: playback jumps over cut ranges, and the export replays the windows
	 * in list order (`clipWindows`). `trimStart`/`trimEnd` become the envelope
	 * so surfaces that don't understand clips still open a sane window. */
	function clipEnvelope(): void {
		if (!clips.length) return;
		trimStart = Math.min(...clips.map((clip) => clip.startSec));
		trimEnd = Math.max(...clips.map((clip) => clip.endSec));
	}

	/** Tolerant clip list from storage / a remote project (ids kept when sane). */
	function parseClips(raw: unknown): VideoClip[] {
		if (!Array.isArray(raw)) return [];
		const out: VideoClip[] = [];
		for (const item of raw.slice(0, 32)) {
			if (!item || typeof item !== 'object') continue;
			const row = item as {
				id?: unknown;
				startSec?: unknown;
				endSec?: unknown;
				freezeSec?: unknown;
				dipSec?: unknown;
				dipTo?: unknown;
				dissolveSec?: unknown;
			};
			const clip = makeVideoClip(Number(row.startSec), Number(row.endSec), Number(row.freezeSec), {
				sec: row.dipSec,
				to: row.dipTo,
				dissolve: row.dissolveSec
			});
			if (!clip) continue;
			if (typeof row.id === 'string' && row.id.trim()) clip.id = row.id.slice(0, 64);
			out.push(clip);
		}
		return out;
	}

	/** The clip the trim sheet's freeze/delete/move buttons act on. */
	const selectedClip = $derived(clips.find((clip) => clip.id === selectedClipId) ?? null);

	/** Hold the selected clip's last frame for `freezeSec` (0 clears it). */
	function setClipFreeze(freezeSec: number): void {
		const id = selectedClipId;
		if (!id) return;
		if ((clips.find((clip) => clip.id === id)?.freezeSec ?? 0) === freezeSec) return;
		snapshot();
		clips = clips.map((clip) => {
			if (clip.id !== id) return clip;
			if (freezeSec <= 0) {
				const { freezeSec: _drop, ...rest } = clip;
				void _drop;
				return rest;
			}
			return { ...clip, freezeSec };
		});
		haptic();
		toasts.info(freezeSec > 0 ? `Holds ${freezeSec}s on the last frame` : 'Freeze removed');
	}

	/** Cross-dissolve into this clip from the previous tail (0 clears it). */
	function setClipDissolve(dissolveSec: number): void {
		const id = selectedClipId;
		if (!id) return;
		snapshot();
		clips = clips.map((clip) => {
			if (clip.id !== id) return clip;
			if (dissolveSec <= 0) {
				const { dissolveSec: _drop, ...rest } = clip;
				void _drop;
				return rest;
			}
			return { ...clip, dissolveSec };
		});
		haptic();
	}

	/** Dip this clip in from black/white (0 clears it). */
	function setClipDip(dipSec: number, dipTo: 'black' | 'white'): void {
		const id = selectedClipId;
		if (!id) return;
		snapshot();
		clips = clips.map((clip) => {
			if (clip.id !== id) return clip;
			if (dipSec <= 0) {
				const { dipSec: _drop, dipTo: _dropTo, ...rest } = clip;
				void _drop;
				void _dropTo;
				return rest;
			}
			return { ...clip, dipSec, dipTo };
		});
		haptic();
	}

	function enableClips(): void {
		if (mediaKind !== 'video' || !duration) {
			toasts.info('Add a video to split it into clips');
			return;
		}
		snapshot();
		const first = makeVideoClip(trimStart, trimEnd ?? duration);
		if (!first) return;
		clips = [first];
		clipMode = true;
		selectedClipId = first.id;
		activeClipIndex = 0;
		clipEnvelope();
		haptic(15);
	}

	function exitClips(): void {
		snapshot();
		clips = [];
		clipMode = false;
		selectedClipId = null;
		activeClipIndex = 0;
		toasts.info('Back to one window — the first cut range may be in the export again');
		haptic();
	}

	/** Split the clip under the playhead. Mobile's clock is source time, so
	 *  this splits the containing window (not an output-timeline position). */
	function splitClipHere(): void {
		if (!clipMode || !clips.length) return;
		const at = Math.max(0, Math.min(currentTime, duration));
		const index = clips.findIndex((clip) => at > clip.startSec + 0.1 && at < clip.endSec - 0.1);
		if (index < 0) {
			toasts.info('Move the playhead inside a clip to split it');
			return;
		}
		const clip = clips[index]!;
		const second = makeVideoClip(at, clip.endSec);
		if (!second) return;
		snapshot();
		clips = [...clips.slice(0, index), { ...clip, endSec: at }, second, ...clips.slice(index + 1)];
		selectedClipId = second.id;
		clipEnvelope();
		toasts.success('Clip split at the playhead');
		haptic();
	}

	function deleteSelectedClip(): void {
		if (!selectedClipId || clips.length <= 1) {
			toasts.info('Keep at least one clip in the sequence');
			return;
		}
		snapshot();
		clips = removeClip(clips, selectedClipId);
		selectedClipId = clips[0]?.id ?? null;
		activeClipIndex = Math.min(activeClipIndex, clips.length - 1);
		clipEnvelope();
		const spot = snapOutOfGap(currentTime);
		seekPlayhead(spot);
		haptic();
	}

	function moveSelectedClip(direction: -1 | 1): void {
		if (!selectedClipId) return;
		const next = moveClip(clips, selectedClipId, direction);
		if (next === clips) return;
		snapshot();
		clips = next;
		haptic();
	}

	function selectClip(clip: VideoClip): void {
		selectedClipId = clip.id;
		activeClipIndex = Math.max(
			0,
			clips.findIndex((row) => row.id === clip.id)
		);
		seekPlayhead(clip.startSec);
	}

	/** Speed follows the state (Trim & speed sheet + ramps) onto the element:
	 *  ramps multiply the base rate at the playhead (timeupdate re-arms this
	 *  ~4×/s during playback, so boundaries cross live). */
	$effect(() => {
		if (videoEl)
			videoEl.playbackRate = Math.min(
				4,
				Math.max(0.25, playbackRate * rateAt(speedWindows, Math.round(currentTime * 1000)))
			);
	});

	/** Stage framing including the active zoom punch (WYSIWYG with exports,
	 *  which compose the same transform at the media clock). */
	const previewTransform = $derived(
		composeZoomWithFraming(mediaTransform, zoomTransformAt(zoomWindows, playheadMs()))
	);
	/** CSS twin of `previewTransform` (same math as `panPercent`): translate
	 *  percentages apply pre-scale, so t = pan · (s−1) / (2s) · 100. */
	const previewCss = $derived.by(() => {
		const f =
			previewTransform.scale > 1
				? ((previewTransform.scale - 1) / (2 * previewTransform.scale)) * 100
				: 0;
		return { x: previewTransform.x * f, y: previewTransform.y * f };
	});

	/** Animated GIF preview: a canvas clock paints the decoded frames (look
	 *  + zoom/pan framing applied) — exactly the base the export burns. */
	$effect(() => {
		const decoded = gif;
		const el = gifCanvasEl;
		if (!decoded || !el || decoded.frames.length < 2) return;
		const ctx = el.getContext('2d');
		if (!ctx) return;
		void mediaTransform;
		void lookId; // re-arm on framing/look changes
		let raf = 0;
		let clock = 0;
		let last = performance.now();
		const span = Math.max(decoded.duration, 0.01);
		const draw = () => {
			const now = performance.now();
			// Paused/scrubbed: the clock chases the timeline playhead (so
			// nudges, Stop and taps move the paused frame — desktop parity);
			// playing: the clock advances and pushes the playhead along.
			if (gifPlaying && !scrubbing) {
				clock = (clock + (now - last) / 1000) % span;
				currentTime = clock;
			} else {
				clock = Math.min(span, Math.max(0, currentTime));
			}
			last = now;
			const box = el.getBoundingClientRect();
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const w = Math.max(1, Math.round(box.width * dpr));
			const h = Math.max(1, Math.round(box.height * dpr));
			if (el.width !== w || el.height !== h) {
				el.width = w;
				el.height = h;
			}
			ctx.clearRect(0, 0, w, h);
			const look = lookCss;
			if (look !== 'none') ctx.filter = look;
			// Zoom punches compose onto the framing at the playhead (WYSIWYG).
			paintGifFrameAt(
				ctx,
				decoded,
				clock,
				el,
				composeZoomWithFraming(
					mediaTransform,
					zoomTransformAt(zoomWindows, Math.round(clock * 1000))
				)
			);
			ctx.filter = 'none';
			raf = requestAnimationFrame(draw);
		};
		raf = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(raf);
	});

	function fmtTime(seconds: number): string {
		if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
		const m = Math.floor(seconds / 60);
		const s = Math.floor(seconds % 60);
		return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
	}

	/** First clip in LIST order — nothing to transition from. */
	const selectedClipIsFirst = $derived(
		!!selectedClip && clips.findIndex((clip) => clip.id === selectedClip.id) === 0
	);

	/** Live dissolve preview: while the source clock sits in a clip's dissolve
	 *  window, a second element replays the PREVIOUS clip's tail underneath. */
	const stageDissolve = $derived.by(() => {
		if (!clipMode || clips.length < 2) return null;
		const index = clips.findIndex(
			(clip) => currentTime >= clip.startSec && currentTime <= clip.endSec
		);
		if (index <= 0) return null;
		const clip = clips[index]!;
		const prev = clips[index - 1]!;
		const dur = clipDissolveSec(clip);
		if (dur <= 0) return null;
		const coverage = dissolveCoverageAt(clip, currentTime);
		if (coverage >= 1) return null;
		return {
			coverage,
			tailSec: Math.max(prev.startSec, prev.endSec - dur) + Math.max(0, currentTime - clip.startSec)
		};
	});
	let tailVideoEl = $state<HTMLVideoElement | null>(null);
	$effect(() => {
		const tail = tailVideoEl;
		const dissolve = stageDissolve;
		if (!tail) return;
		if (!dissolve) {
			if (!tail.paused) tail.pause();
			return;
		}
		if (Math.abs(tail.currentTime - dissolve.tailSec) > 0.25) tail.currentTime = dissolve.tailSec;
		if (playing && tail.paused) void tail.play().catch(() => undefined);
		if (!playing && !tail.paused) tail.pause();
	});

	/** Live dip preview: the source clock lands inside a clip that opens with a
	 *  dip, so the stage shows the same ramp the export paints. */
	const stageDip = $derived.by(() => {
		const clip = clips.find(
			(item) => item.dipSec && currentTime >= item.startSec && currentTime <= item.endSec
		);
		if (!clip) return { coverage: 0, color: '#000000' };
		return {
			coverage: dipCoverageAt(clip, currentTime),
			color: clip.dipTo === 'white' ? '#ffffff' : '#000000'
		};
	});

	const playheadPct = $derived(duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0);

	/* ------------------------------------------------------------------ *
	 * Draw layer mutations (a ladder of the desktop studio's group model)
	 * ------------------------------------------------------------------ */

	function snapshotDrawings() {
		drawingUndo = [...drawingUndo.slice(-24), normalizeDrawingGroups(drawingGroups)];
		drawingRedo = [];
		drawingUndoDepth = drawingUndo.length;
		drawingRedoDepth = 0;
	}

	/** Append a stroke: into the last group while the style matches, else a
	 *  fresh group (≤ MAX_DRAWING_GROUPS, like the desktop layer ladder). */
	function addDrawingStroke(stroke: ReturnType<typeof makeDrawingStroke>) {
		const last = drawingGroups[drawingGroups.length - 1];
		const styleMatches =
			last &&
			last.playback === 'static' &&
			last.strokes[0] &&
			last.strokes[0].tool === stroke.tool &&
			last.strokes[0].color === stroke.color &&
			Math.abs(last.strokes[0].width - stroke.width) < 1e-6 &&
			Math.abs(last.strokes[0].opacity - stroke.opacity) < 1e-6 &&
			last.strokes.length < 100;
		if (!styleMatches && drawingGroups.length >= MAX_DRAWING_GROUPS) {
			toasts.warning(`You can add up to ${MAX_DRAWING_GROUPS} drawing layers`);
			return;
		}
		snapshotDrawings();
		drawingGroups = styleMatches
			? drawingGroups.map((group, i) =>
					i === drawingGroups.length - 1 ? { ...group, strokes: [...group.strokes, stroke] } : group
				)
			: [
					...drawingGroups,
					{
						id: `drawing-${Date.now().toString(36)}`,
						label: `Drawing ${drawingGroups.length + 1}`,
						playback: 'static',
						startMs: 0,
						visibleFromMs: 0,
						strokes: [stroke]
					}
				];
	}

	function undoDrawing() {
		const previous = drawingUndo[drawingUndo.length - 1];
		if (!previous) return;
		drawingRedo = [...drawingRedo, normalizeDrawingGroups(drawingGroups)];
		drawingGroups = previous;
		drawingUndo = drawingUndo.slice(0, -1);
		drawingUndoDepth = drawingUndo.length;
		drawingRedoDepth = drawingRedo.length;
	}

	function redoDrawing() {
		const next = drawingRedo[drawingRedo.length - 1];
		if (!next) return;
		drawingUndo = [...drawingUndo, normalizeDrawingGroups(drawingGroups)];
		drawingGroups = next;
		drawingRedo = drawingRedo.slice(0, -1);
		drawingUndoDepth = drawingUndo.length;
		drawingRedoDepth = drawingRedo.length;
	}

	function clearDrawings() {
		if (!drawingGroups.length) return;
		snapshotDrawings();
		drawingGroups = [];
	}

	/* ------------------------------------------------------------------ *
	 * Exit → auto-save a WIP slot (no dead ends; resumable from /studio)
	 * ------------------------------------------------------------------ */

	/** Tiny JPEG snapshot of the staged media for draft thumbnails (studio
	 *  home hero + the Drafts sheet). Drawn from the live element, so it
	 *  reflects the current look/trim frame — best effort, never fatal. */
	function stagePreviewDataUrl(): string | null {
		const el: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null =
			mediaKind === 'video' ? videoEl : (gifCanvasEl ?? imgEl);
		if (!el) return null;
		const w = el instanceof HTMLVideoElement ? el.videoWidth : el.width;
		const h = el instanceof HTMLVideoElement ? el.videoHeight : el.height;
		if (!w || !h) return null;
		try {
			const tw = 144;
			const canvas = document.createElement('canvas');
			canvas.width = tw;
			canvas.height = Math.max(1, Math.round((h / w) * tw));
			const ctx = canvas.getContext('2d');
			if (!ctx) return null;
			ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
			return canvas.toDataURL('image/jpeg', 0.72);
		} catch {
			return null;
		}
	}

	async function saveWip() {
		const label =
			resumedLabel ||
			overlays
				.find((o) => o.text.trim() && !isStickerOverlay(o))
				?.text.trim()
				.slice(0, 40) ||
			(sfxCues.length ? `Sound meme · ${SFX_LABELS[sfxCues[0]!.sfx as MemeSfxId]}` : '') ||
			'Mobile draft';
		let media: MemeSlotMedia | null;
		if (pickedFile) {
			try {
				media = await memeSlots.saveMediaFile(pickedFile);
			} catch {
				// Fallback keeps small projects usable when IndexedDB is blocked
				// (same ladder as the desktop studio's save point).
				media = await mediaToDraftDataUrl(pickedFile);
			}
			if (media) {
				const preview = stagePreviewDataUrl();
				if (preview) media.previewDataUrl = preview;
			}
		} else {
			// Resumed slot whose media restored fine: keep its reference so the
			// overwrite below never strips the bytes (pickedFile covers replaced
			// media; this branch covers the untouched resume).
			media = resumedMedia;
		}
		const hasWork = overlays.length > 0 || media !== null;
		if (!hasWork) return;
		memeSlots.save({
			// Resume loop: overwrite the slot we restored instead of piling up
			// near-duplicate WIPs on every exit.
			...(resumedSlotId ? { id: resumedSlotId } : {}),
			label,
			media,
			mediaKindValue: media ? mediaKind : null,
			overlays,
			sfxCues,
			imageLayers,
			drawingGroups,
			caption,
			altText: normalizeAltText(altText),
			sensitive,
			destination: destinations[0] ?? 'bitz',
			destinations,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId,
			musicGain,
			musicLoop,
			trimStartSec: trimStart,
			trimEndSec: trimEnd,
			playbackRate,
			// Expert clip sequence is part of the project — save the list itself.
			...(clipMode && clips.length
				? { clips: clips.map((clip) => ({ ...clip })), expertTimeline: true }
				: {}),
			zoomWindows,
			fxWindows,
			speedWindows
		});
		toasts.info(`“${label}” saved to Work in progress`);
	}

	function exit() {
		void saveWip().then(() => {
			draftWriter.flush(); // keep the auto-draft for post-exit recovery
			onexit();
		});
	}

	/* ------------------------------------------------------------------ *
	 * Templates (`?panel=templates`): save the current layout (with its timed
	 * extras — cues, tracks, sticker layers) and apply saved layouts or the
	 * built-in starters. Same store + factories the desktop studio uses.
	 * ------------------------------------------------------------------ */

	let templateName = $state('');

	/** Community catalog: load (throttled in-store) + author profiles when the
	 *  Layouts sheet opens — the shared marketplace over shared-template
	 *  events (kind 30078), same flow as the desktop market dialog. */
	$effect(() => {
		if (panel !== 'templates') return;
		void sharedTemplatesStore.load();
		profiles.ensure([...new Set(sharedTemplatesStore.list.map((t) => t.creatorPubkey))]);
	});

	function useSharedTemplate(eventId: string) {
		const row = templateMarketplace.rows.find((r) => r.template.eventId === eventId);
		if (!row) return;
		// importUnlocked returns void — call the store import directly so the
		// saved template comes back and lands on the canvas immediately.
		void sharedTemplatesStore.import(row.template).then((saved) => {
			if (saved) applySavedTemplate(saved);
		});
	}

	async function shareSavedTemplate(id: string) {
		await sharedTemplatesStore.share(id);
	}

	function saveCurrentTemplate() {
		try {
			const saved = memeTemplates.save(templateName, overlays, 'i-lucide-bookmark', {
				sfxCues,
				zoomWindows,
				fxWindows,
				speedWindows,
				imageLayers
			});
			templateName = '';
			toasts.success(`Layout “${saved.label}” saved`);
			haptic();
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not save that layout');
		}
	}

	/** Apply a saved layout: fresh overlay ids + fresh timed extras (v2).
	 *  Extras the template carries REPLACE the matching tracks — applying a
	 *  layout is a whole-canvas statement, like the desktop studio. */
	function applySavedTemplate(tpl: SavedMemeTemplate) {
		overlays = memeTemplates.apply(tpl);
		const extras = memeTemplates.applyExtras(tpl);
		if (extras.sfxCues) sfxCues = extras.sfxCues;
		if (extras.zoomWindows) zoomWindows = extras.zoomWindows;
		if (extras.fxWindows) fxWindows = extras.fxWindows;
		if (extras.speedWindows) speedWindows = extras.speedWindows;
		if (extras.imageLayers) {
			imageLayers = extras.imageLayers;
			for (const layer of imageLayers) void cacheLayerAssets(layer.src);
		}
		selectedId = overlays[0]?.id ?? null;
		selectedLayerId = imageLayers[0]?.id ?? null;
		toasts.info(`“${tpl.label}” applied`);
		haptic();
	}

	/** Apply a built-in starter (fresh factory outputs every time). */
	function applyStarterTemplate(tpl: MemeStudioTemplate) {
		overlays = tpl.overlays();
		sfxCues = tpl.sfxCues ? tpl.sfxCues() : sfxCues;
		zoomWindows = tpl.zoomWindows ? tpl.zoomWindows() : zoomWindows;
		fxWindows = tpl.fxWindows ? tpl.fxWindows() : fxWindows;
		speedWindows = tpl.speedWindows ? tpl.speedWindows() : speedWindows;
		selectedId = overlays[0]?.id ?? null;
		toasts.info(`“${tpl.label}” starter applied`);
		haptic();
	}

	/* ------------------------------------------------------------------ *
	 * Drafts sheet (`?panel=drafts` — resume in place, docs/ui/edit2.html
	 * draft grid): bank the current canvas first, then swap slots.
	 * ------------------------------------------------------------------ */

	function agoLabel(savedAt: number): string {
		const sec = Math.max(1, Math.round((Date.now() - savedAt) / 1000));
		if (sec < 60) return `${sec}s ago`;
		const min = Math.round(sec / 60);
		if (min < 60) return `${min}m ago`;
		const hr = Math.round(min / 60);
		if (hr < 24) return `${hr}h ago`;
		return `${Math.round(hr / 24)}d ago`;
	}

	async function resumeDraft(id: string) {
		if (publishBusy || draftLoading) return;
		closeSheet();
		// No dead ends: bank whatever is on the canvas before swapping. For a
		// re-tap of the same draft this is a harmless round trip (save → seed).
		await saveWip();
		await seedSlotHandoff(id);
	}

	async function startFreshDraft() {
		if (publishBusy || draftLoading) return;
		await saveWip(); // bank current work, if any
		clearQueue();
		draftWriter.clear();
		if (ownedUrl) URL.revokeObjectURL(ownedUrl);
		ownedUrl = null;
		pickedFile = null;
		mediaUrl = null;
		mediaKind = null;
		overlays = [];
		selectedId = null;
		lookId = 'none';
		adjust = { ...DEFAULT_ADJUST };
		musicSoundId = null;
		musicGain = DEFAULT_BED_GAIN;
		musicLoop = true;
		trimStart = 0;
		trimEnd = null;
		playbackRate = 1;
		sfxCues = [];
		zoomWindows = [];
		fxWindows = [];
		speedWindows = [];
		caption = '';
		altText = '';
		sensitive = false;
		destinations = ['bitz'];
		remixSource = null;
		sourceCredit = '';
		resumedSlotId = null;
		resumedLabel = '';
		resumedMedia = null;
		clips = [];
		clipMode = false;
		selectedClipId = null;
		activeClipIndex = 0;
		imageLayers = [];
		selectedLayerId = null;
		drawingGroups = [];
		drawingUndo = [];
		drawingRedo = [];
		drawingUndoDepth = 0;
		drawingRedoDepth = 0;
		drawActive = false;
		undoStack.length = 0;
		redoStack.length = 0;
		undoDepth = 0;
		redoDepth = 0;
		toasts.info('Fresh canvas — pick media to start');
	}

	function discardDraft(id: string) {
		const slot = memeSlots.list.find((s) => s.id === id);
		memeSlots.remove(id);
		if (resumedSlotId === id) {
			resumedSlotId = null;
			resumedLabel = '';
			resumedMedia = null;
		}
		if (slot) toasts.info(`“${slot.label}” deleted`);
	}

	/** Publish sheet secondary (docs/ui/edit3.html “Save Draft”): bank the
	 *  WIP and return to the studio home. */
	async function saveDraftAndExit() {
		if (publishBusy) return;
		closeSheet();
		await saveWip();
		onexit();
	}

	/* ------------------------------------------------------------------ *
	 * Publish (Phase 3 — docs/ui/edit3.html Screen 6)
	 * ------------------------------------------------------------------ */

	let caption = $state('');
	/** Tracked @mentions from the shared caption composer — rewritten to
	 *  nostr:npub entities at publish (NIP-27, same as every other surface). */
	let captionMentions = $state<TrackedMention[]>([]);
	let tagDraft = $state('');
	let destinations = $state<MemeDestination[]>(['bitz']);
	let license = $state<RemixLicense>('CC0-1.0');
	let sensitive = $state(false);
	/** NIP-31 description (screen readers) — the burned-in captions are pixels,
	 *  so this is the only description assistive tech receives. Empty = publish
	 *  the live suggestion instead of nothing. */
	let altText = $state('');
	/** Publish extras (desktop parity): upload provider, rare-bitz PoW and
	 *  AI-provenance — all ride the same options the desktop studio passes. */
	let selectedProvider = $state<MediaProviderId | 'none'>('none');
	let showPow = $state(false);
	let pow = $state(powPrefs.state.lastDifficulty);
	let aiAssisted = $state(false);
	/** Value-split manifest (CRE-008): rows must sum to exactly 10,000 bps to
	 *  ride the bitz publish — same validation + tags as the desktop studio. */
	let splitRows = $state<SplitRow[]>([]);
	let splitsOpen = $state(false);
	/** "Save to device" disclosure in the publish sheet — collapsed by default
	 *  so publishing stays the single obvious action. */
	let exportOpen = $state(false);
	/** Guests can compose and export; publishing needs a key (no late failure). */
	const signedIn = $derived(!!identity.current);
	const splitCheck = $derived(
		splitRows.length ? validateSplits(splitRows) : ({ ok: true } as const)
	);
	const splitTotal = $derived(splitRows.reduce((sum, row) => sum + row.basisPoints, 0));
	let pubPhase = $state<'idle' | 'rendering' | 'uploading' | 'publishing' | 'done' | 'error'>(
		'idle'
	);
	/** The published event (success overlay's "View …" link — desktop parity:
	 *  bitz posts link to /bitz#bitz=<id>, notes to /note/<id>). */
	let publishedEventId = $state<string | null>(null);
	let publishedKind = $state<'bitz' | 'note' | null>(null);
	let pubLabel = $state('');
	let pubPercent = $state(0);
	let pubError = $state('');
	/** The rendered artifact's vital stats — surfaced in the progress overlay
	 *  the moment rendering finishes (size · resolution · duration), so the
	 *  creator knows exactly what is being uploaded/exported. */
	let renderedInfo = $state<{ bytes: number; dim: string; durationSec?: number } | null>(null);
	const publishBusy = $derived(
		pubPhase === 'rendering' || pubPhase === 'uploading' || pubPhase === 'publishing'
	);

	/**
	 * Live NIP-31 description draft — quotes the burned-in captions (a screen
	 * reader cannot read pixels) and the exported length for moving work, so an
	 * untouched publish still ships a real description.
	 */
	const altSuggestion = $derived(
		suggestAltText({
			caption,
			lines: overlays.map((overlay) => overlay.text),
			mediaKind,
			durationSec:
				mediaKind === 'video'
					? Math.max(0, (trimEnd ?? duration) - trimStart) / (playbackRate || 1)
					: 0,
			motion: mediaKind === 'image' && (exportSettings.stillMotion !== 'none' || sfxCues.length > 0)
		})
	);

	/** Which pipeline step the overlay is on (1–3) + its share of the bar —
	 *  rendering owns 0–70%, uploading 70–99%, broadcast the final sliver. */
	const pubStep = $derived.by(() => {
		if (pubPhase === 'rendering' || pubPhase === 'idle') return { index: 1, from: 0, to: 70 };
		if (pubPhase === 'uploading') return { index: 2, from: 70, to: 99 };
		return { index: 3, from: 99, to: 100 };
	});
	/** The overlay's composite percent — per-step progress mapped into the
	 *  step's band (uploading's 0–100 becomes 70–99, so the bar never jumps). */
	const pubPercentTotal = $derived.by(() => {
		const step = pubStep;
		return Math.min(100, Math.round(step.from + (pubPercent / 100) * (step.to - step.from)));
	});

	let imgEl = $state<HTMLImageElement | null>(null);

	/** Hashtags parsed live from the caption (they ride the event as t-tags). */
	const captionTags = $derived(
		[...caption.matchAll(/#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1] ?? '').filter(Boolean)
	);

	function addTag() {
		const tag = tagDraft
			.trim()
			.replace(/^#+/, '')
			.replace(/[^\p{L}\p{N}_-]/gu, '');
		tagDraft = '';
		if (!tag) return;
		if (!captionTags.includes(tag)) caption = `${caption.trim()} #${tag}`.trim();
	}

	function removeTag(tag: string) {
		caption = caption.replace(new RegExp(`\\s?#${tag}\b`, 'gu'), '').trim();
	}

	function toggleDestination(id: MemeDestination) {
		destinations = destinations.includes(id)
			? destinations.length > 1
				? destinations.filter((d) => d !== id)
				: destinations
			: [...destinations, id];
	}

	function paintOverlaysAt(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, atMs: number) {
		for (const o of overlays) paintOverlay(ctx, o, canvas, { atMs });
	}

	/** Cue decoder for export mixes: custom sounds decode from the shared
	 *  library store; synth cues need no PCM (recipes render in the mixer). */
	const cueDecodeSound = (soundId: string) =>
		soundId ? libraryDecodeSound(soundId) : Promise.resolve(null);

	/** Cue display name — synth labels from the catalog, custom from the
	 *  library (orphaned cues fall back gracefully). */
	function cueLabel(cue: MemeSfxCue): string {
		if (cue.sfx !== CUSTOM_SOUND_KEY) return SFX_LABELS[cue.sfx as MemeSfxId] ?? cue.sfx;
		return soundLibrary.list.find((s) => s.id === cue.soundId)?.label ?? 'Saved sound';
	}

	/** Preview a saved library sound through the shared sound IO. */
	function previewSound(sound: LibrarySound) {
		void soundIO.preview(sound);
	}

	/** Stage a saved library sound as a cue at the playhead (desktop parity). */
	function addCustomCue(sound: LibrarySound) {
		if (sfxCues.length >= MAX_SFX_CUES) {
			toasts.error(`Sound cues cap out at ${MAX_SFX_CUES}`);
			return;
		}
		const cue = normalizeSfxCue({
			sfx: CUSTOM_SOUND_KEY,
			soundId: sound.id,
			atMs: playheadMs(),
			gain: 1
		});
		if (cue) {
			sfxCues = [...sfxCues, cue];
			haptic();
		}
	}

	interface RenderedMeme {
		file: File;
		dim: string;
		durationSec?: number;
	}

	/** Still render (image media): shared `paintMemeBase` + `paintOverlay` —
	 *  the exact same primitives the desktop studio burns into its exports. */
	async function renderStill(): Promise<RenderedMeme> {
		if (gif) {
			// Animated GIF base: silent → a true looping .gif; with sound cues
			// → the recorder path (video with mixed audio), like sound-on-static.
			if (sfxCues.length) return renderGifVideo();
			return renderAnimatedGif();
		}
		const img = imgEl;
		if (!img || !img.naturalWidth) throw new Error('Add a photo first');
		// Artboard (cover-fit crop) or the source's own frame — the same math
		// as the desktop studio, so what the stage previews is what exports.
		const size =
			artboardId === 'source'
				? targetSize({ width: img.naturalWidth, height: img.naturalHeight })
				: evenSize(renderTarget);
		const canvas = document.createElement('canvas');
		canvas.width = size.width;
		canvas.height = size.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas is unavailable in this browser');
		paintMemeBase(ctx, canvas, {
			mediaKind: 'image',
			gif: null,
			stageImg: img,
			stageVideo: null,
			lookCss: lookCss,
			// The framing the preview shows (zoom gesture + pan) is the framing
			// the export burns — never an identity stub (WYSIWYG).
			mediaTransform,
			// Plain still: fx evaluate where the windows say (a static image
			// has no timeline — media time 0).
			fxWindows: fxWindows.length ? fxWindows : undefined
		});
		// Draw layer: static groups paint fully on stills (desktop order —
		// drawings sit above the media, beneath the captions).
		paintDrawingGroups(ctx, drawingGroups, canvas);
		paintOverlaysAt(ctx, canvas, 0);
		// Plain still: encode straight to PNG. A Ken Burns move is a clock too,
		// so it records instead of encoding a single frame.
		if (!sfxCues.length && exportSettings.stillMotion === 'none') {
			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
			if (!blob) throw new Error('Rendering the meme failed');
			return {
				file: new File([blob], `meme-${Date.now()}.png`, { type: 'image/png' }),
				dim: `${size.width}x${size.height}`
			};
		}
		// Sound-on-static (desktop behavior): an image with cue sounds exports
		// as a video — the painted frame plus the mixed cue track.
		const cueEndSec = sfxCues.length ? (sfxCues[sfxCues.length - 1]!.atMs + 800) / 1000 : 0;
		const motionFloor = exportSettings.stillMotion !== 'none' ? STILL_MOTION_DURATION_SEC : 0;
		const runtimeSec = Math.max(motionFloor, cueEndSec, 1);
		const cueTrack = await cueAudioTrack(runtimeSec, sfxCues, cueDecodeSound, musicBed);
		const file = await recordMeme({
			canvas,
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			totalMs: runtimeSec * 1000,
			extraTracks: cueTrack ? [cueTrack] : [],
			paint: (c, elapsedMs) => {
				c.clearRect(0, 0, canvas.width, canvas.height);
				paintMemeBase(c, canvas, {
					mediaKind: 'image',
					gif: null,
					stageImg: img,
					stageVideo: null,
					lookCss: lookCss,
					mediaTransform: composeStillMotion(
						mediaTransform,
						stillMotionAt(
							exportSettings.stillMotion,
							runtimeSec > 0 ? elapsedMs / (runtimeSec * 1000) : 0
						)
					),
					// Static base: fx run on the sound-meme's export clock —
					// windows fire at their times as the timeline advances.
					fxWindows: fxWindows.length ? fxWindows : undefined,
					fxAtMs: elapsedMs
				});
				paintImageOverlays(
					c,
					renderImageLayers,
					layerBitmapFor,
					canvas,
					elapsedMs,
					layerAssets.painterFor
				);
				paintDrawingGroups(c, drawingGroups, canvas);
				paintOverlaysAt(c, canvas, elapsedMs);
			}
		});
		return { file, dim: `${size.width}x${size.height}`, durationSec: runtimeSec };
	}

	/** Animated GIF export (silent): paint each decoded frame with the look,
	 *  framing, sticker layers, drawings and captions at that frame's time,
	 *  then encode through the shared GIF encoder. Fresh canvas per frame —
	 *  the encoder reads sources asynchronously. */
	async function renderAnimatedGif(): Promise<RenderedMeme> {
		const decoded = gif;
		if (!decoded) throw new Error('Add a GIF first');
		const size = evenSize(
			artboardId === 'source'
				? targetSize({ width: decoded.width, height: decoded.height })
				: renderTarget
		);
		const look = lookCss;
		const frames: GifEncodeFrame[] = [];
		for (const frame of decoded.frames) {
			const canvas = document.createElement('canvas');
			canvas.width = size.width;
			canvas.height = size.height;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('Canvas is unavailable in this browser');
			if (look !== 'none') ctx.filter = look;
			paintGifFrameAt(ctx, decoded, frame.timestamp, canvas, mediaTransform);
			ctx.filter = 'none';
			paintImageOverlays(
				ctx,
				renderImageLayers,
				layerBitmapFor,
				canvas,
				frame.timestamp * 1000,
				layerAssets.painterFor
			);
			paintDrawingGroups(ctx, drawingGroups, canvas);
			paintOverlaysAt(ctx, canvas, frame.timestamp * 1000);
			frames.push({ source: canvas, delayMs: Math.max(20, Math.round(frame.duration * 1000)) });
		}
		const blob = await encodeAnimatedGif(frames, size);
		return {
			file: new File([blob], `meme-${Date.now()}.gif`, { type: 'image/gif' }),
			dim: `${size.width}x${size.height}`,
			durationSec: decoded.duration
		};
	}

	/** GIF + sound cues: realtime recorder pass on the GIF's looped clock
	 *  (the same treatment the desktop gives gif-with-sound exports). */
	async function renderGifVideo(): Promise<RenderedMeme> {
		const decoded = gif;
		if (!decoded) throw new Error('Add a GIF first');
		if (!canRenderVideoMeme())
			throw new Error("This browser can't render animated memes — try Chrome or Edge");
		const runtimeSec = Math.max(
			decoded.duration,
			sfxCues.length ? (sfxCues[sfxCues.length - 1]!.atMs + 800) / 1000 : 0
		);
		const size = evenSize(
			artboardId === 'source'
				? targetSize({ width: decoded.width, height: decoded.height })
				: renderTarget
		);
		const canvas = document.createElement('canvas');
		canvas.width = size.width;
		canvas.height = size.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas is unavailable in this browser');
		const cueTrack = await cueAudioTrack(runtimeSec, sfxCues, cueDecodeSound, musicBed);
		const look = lookCss;
		const file = await recordMeme({
			canvas,
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			totalMs: runtimeSec * 1000,
			extraTracks: cueTrack ? [cueTrack] : [],
			onProgress: (p) => (pubPercent = p),
			paint: (c, elapsedMs) => {
				c.clearRect(0, 0, canvas.width, canvas.height);
				const loopMs = decoded.duration > 0 ? elapsedMs % Math.round(decoded.duration * 1000) : 0;
				if (look !== 'none') c.filter = look;
				paintGifFrameAt(c, decoded, loopMs / 1000, canvas, mediaTransform);
				c.filter = 'none';
				paintImageOverlays(
					c,
					renderImageLayers,
					layerBitmapFor,
					canvas,
					loopMs,
					layerAssets.painterFor
				);
				paintDrawingGroups(c, drawingGroups, canvas, loopMs);
				paintOverlaysAt(c, canvas, loopMs);
			}
		});
		return { file, dim: `${size.width}x${size.height}`, durationSec: runtimeSec };
	}

	/** Video render: the shared `renderVideoMeme` recorder session (the exact
	 *  desktop path): source-clip audio rides the WebAudio graph, speed ramps
	 *  drive the element's playbackRate per frame, zoom punches + frame-FX
	 *  compose at the media clock, and annotations paint over it all. */
	async function renderVideo(): Promise<RenderedMeme> {
		const video = videoEl;
		if (!video) throw new Error('Add a video first');
		const winStart = trimStart;
		const winEnd = trimEnd ?? (video.duration || 0);
		// Expert clips: the recorder replays the windows in list order, so the
		// export length and the cue clock both go through the clip sequence.
		const exportClips =
			clipMode && clips.length ? clipExportWindows(clips, video.duration || duration) : null;
		// Export length under any speed curve: map the window (or the whole clip
		// sequence) through the ramps, then compress by the base rate (mirrors
		// the desktop studio's mediaSpanExportSec math).
		const runtimeSec = Math.max(
			0.5,
			exportClips
				? clipsExportDurationSec(clips, speedWindows, playbackRate)
				: (mediaMsToExportMs(speedWindows, winEnd * 1000) / 1000 - winStart) / (playbackRate || 1)
		);
		const size = evenSize(
			artboardId === 'source'
				? targetSize({
						width: video.videoWidth || 1080,
						height: video.videoHeight || 1920
					})
				: renderTarget
		);
		// Cue sheet → export timeline (clip slots, else trim window + speed), then
		// a mixed audio track for the recorder (synth-only cues need no decoder).
		const exportCues = exportClips
			? retimeCuesToClips(sfxCues, clips, speedWindows, playbackRate)
			: shiftCuesForExportWithSpeeds(sfxCues, speedWindows, winStart, playbackRate, runtimeSec);
		const cueTrack = exportCues.length
			? await cueAudioTrack(runtimeSec, exportCues, cueDecodeSound, musicBed)
			: null;
		video.pause();
		const { blob, mimeType } = await renderVideoMeme(video, overlays, {
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			extraTracks: cueTrack ? [cueTrack] : [],
			sourceAudio: mediaKind === 'video' ? includeSourceAudio : false,
			lookCss: lookCss,
			imageLayers: renderImageLayers,
			drawingGroups,
			bitmaps: layerAssets.bitmaps,
			animPainters: layerAssets.painterFor,
			target: { width: size.width, height: size.height },
			mediaTransform,
			// Punch-in zoom rides the media clock (source.currentTime), so the
			// same media-time windows the preview runs export 1:1 — no trim/rate
			// remap needed (the recorder replays source time).
			mediaTransformAt: zoomWindows.length
				? (mediaTimeMs) =>
						composeZoomWithFraming(mediaTransform, zoomTransformAt(zoomWindows, mediaTimeMs))
				: undefined,
			fxWindows: fxWindows.length ? fxWindows : undefined,
			speedWindows: speedWindows.length ? speedWindows : undefined,
			// Expert clip sequence replaces the trim window (same recorder path
			// as the desktop studio).
			clipWindows: exportClips ?? undefined,
			trimStartSec: exportClips ? undefined : winStart,
			trimEndSec: exportClips || !Number.isFinite(winEnd) ? undefined : winEnd,
			playbackRate,
			onProgress: (p) => (pubPercent = p.percent)
		});
		const file = new File(
			[blob],
			`meme-${Date.now()}.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`,
			{ type: mimeType }
		);
		return { file, dim: `${size.width}x${size.height}`, durationSec: runtimeSec };
	}

	/** Still-image export (user choice): JPEG of the CURRENT playhead frame
	 *  from ANY source (video draws the element's frame, GIF paints the
	 *  playhead frame, stills draw their pixels) — the desktop studio's
	 *  exportStillImageMeme. */
	async function renderStillImage(): Promise<RenderedMeme> {
		const size = evenSize(renderTarget);
		const canvas = document.createElement('canvas');
		canvas.width = size.width;
		canvas.height = size.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas is unavailable in this browser');
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		if (!(mediaKind === 'video' && videoEl) && !gif && !imgEl) {
			throw new Error('Add media first');
		}
		paintMemeBase(ctx, canvas, {
			mediaKind,
			gif,
			stageImg: imgEl,
			stageVideo: videoEl,
			lookCss: lookCss,
			mediaTransform: composeZoomWithFraming(
				mediaTransform,
				zoomTransformAt(zoomWindows, playheadMs())
			),
			fxWindows: fxWindows.length ? fxWindows : undefined,
			fxAtMs: playheadMs()
		});
		paintImageOverlays(
			ctx,
			renderImageLayers,
			layerBitmapFor,
			canvas,
			playheadMs(),
			layerAssets.painterFor
		);
		paintDrawingGroups(ctx, drawingGroups, canvas, playheadMs());
		paintOverlaysAt(ctx, canvas, playheadMs());
		const enc = stillEncode(exportSettings.stillFormat, exportSettings.jpegQuality);
		const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, enc.mime, enc.quality));
		if (!blob) throw new Error('Could not encode the still');
		return {
			file: new File([blob], `meme-${Date.now()}.${enc.ext}`, { type: enc.mime }),
			dim: `${size.width}x${size.height}`
		};
	}

	/** Explicit-format renderer (the export sheet's engine): re-runs the SAME
	 *  burn pipeline as publishing but honors the creator's format choice —
	 *  image = JPEG frame, gif = true looping .gif (image/GIF bases only),
	 *  video = the recorder stack. Mirrors the desktop's exportMeme() rules. */
	async function renderForExport(format: MemeExportFormat): Promise<RenderedMeme> {
		if (!mediaUrl || !mediaKind) throw new Error('Add a photo or video first');
		await ensureCutouts();
		if (format === 'image') return renderStillImage();
		if (format === 'gif') {
			if (mediaKind === 'video') {
				throw new Error('GIF export starts from an image or GIF base — pick Image or Video');
			}
			return renderAnimatedGif();
		}
		// video: any base with a clock
		if (!canRenderVideoMeme()) {
			throw new Error("This browser can't render animated memes — try Chrome or Edge");
		}
		if (gif) return renderGifVideo();
		if (mediaKind === 'video') return renderVideo();
		// Sound-on-static → recorder video; a Ken Burns move is a clock too, so a
		// silent photo with a motion records instead of throwing.
		if (sfxCues.length || exportSettings.stillMotion !== 'none') return renderStill();
		throw new Error(
			'A video export needs a timeline — add a sound cue, pick a still motion, or use Image / GIF'
		);
	}

	/* ---- Export to device (functional export of image / GIF / video) ------ */
	/** Picked export format (publish keeps AUTO — the network gets the
	 *  inferred format; export is the explicit-format path). */
	let exportFormat = $state<MemeExportFormat>('auto');
	/** True while an export-to-device runs (rides the same progress overlay). */
	let exporting = $state(false);
	const outputFormatLabel = $derived.by(() => {
		if (exportFormat === 'image') return 'Image';
		if (exportFormat === 'gif') return 'GIF';
		if (exportFormat === 'video') return 'Video';
		if (gif) return 'GIF';
		// A photo with a Ken Burns move is a video export, exactly like one with
		// sound cues — the motion is the clock.
		if (mediaKind === 'image')
			return sfxCues.length || exportSettings.stillMotion !== 'none' ? 'Video' : 'Image';
		return 'Video';
	});

	function humanBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	/** "4.2 MB · 1080×1920 · 00:12" — the rendered file's one-line stats. */
	const renderedStats = $derived.by(() => {
		const info = renderedInfo;
		if (!info) return '';
		const parts = [humanBytes(info.bytes), info.dim];
		if (info.durationSec && info.durationSec >= 1) parts.push(fmtTime(info.durationSec));
		return parts.join(' · ');
	});

	/** Save the rendered meme to the device — the SAME pipeline as publishing
	 *  (captions, layers, looks, sounds, trim, speed all burned in) but the
	 *  file goes to Downloads/the share sheet instead of a relay. */
	async function exportToDevice(): Promise<void> {
		if (exporting || publishBusy) return;
		if (!mediaUrl || !mediaKind) {
			toasts.error('Add a photo or video first');
			return;
		}
		const needsRecorder =
			exportFormat !== 'image' &&
			(mediaKind === 'video' || !!gif || (mediaKind === 'image' && sfxCues.length > 0));
		if (needsRecorder && !canRenderVideoMeme()) {
			toasts.error("This browser can't render animated memes — try Chrome or Edge");
			return;
		}
		if (mediaKind === 'video' && videoEl) videoEl.pause();
		exporting = true;
		pubError = '';
		pubPercent = 0;
		renderedInfo = null;
		pubPhase = 'rendering';
		pubLabel = `Rendering ${outputFormatLabel}…`;
		try {
			const rendered = await renderForExport(exportFormat);
			renderedInfo = {
				bytes: rendered.file.size,
				dim: rendered.dim,
				durationSec: rendered.durationSec
			};
			pubPhase = 'idle';
			const url = URL.createObjectURL(rendered.file);
			// Web Share API (files) beats an anchor download on mobile — it
			// hands the file to the OS (Save to Photos / Files / apps). iOS
			// Safari can't download anchor blobs to the gallery.
			const shareFile = new File([rendered.file], rendered.file.name, {
				type: rendered.file.type
			});
			const nav = navigator as Navigator & {
				canShare?: (data: { files?: File[] }) => boolean;
			};
			if (nav.canShare?.({ files: [shareFile] })) {
				try {
					await navigator.share({
						files: [shareFile],
						title: 'BitOS meme'
					});
					toasts.success(`Exported ${rendered.file.name} · ${humanBytes(rendered.file.size)}`);
					return;
				} catch (e) {
					// AbortError = user dismissed the sheet — not a failure.
					if (e instanceof DOMException && e.name === 'AbortError') return;
					/* fall through to the anchor download */
				}
			}
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = rendered.file.name;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			// Give the download a beat to start before revoking the blob URL.
			setTimeout(() => URL.revokeObjectURL(url), 30_000);
			toasts.success(`Exported ${rendered.file.name} · ${humanBytes(rendered.file.size)}`);
		} catch (e) {
			pubPhase = 'error';
			pubError = exportErrorMessage(e);
		} finally {
			exporting = false;
		}
	}

	async function publishNow() {
		if (publishBusy) return;
		if (!mediaUrl || !mediaKind) {
			toasts.error('Add a photo or video first');
			return;
		}
		if (
			(mediaKind === 'video' || (mediaKind === 'image' && sfxCues.length > 0)) &&
			!canRenderVideoMeme()
		) {
			toasts.error("This browser can't render animated memes — try Chrome or Edge");
			return;
		}
		pubError = '';
		pubPercent = 0;
		renderedInfo = null;
		publishedEventId = null;
		publishedKind = null;
		try {
			pubPhase = 'rendering';
			pubLabel = 'Rendering meme…';
			const rendered = mediaKind === 'video' ? await renderVideo() : await renderStill();
			renderedInfo = {
				bytes: rendered.file.size,
				dim: rendered.dim,
				durationSec: rendered.durationSec
			};

			pubPhase = 'uploading';
			pubLabel = 'Uploading to your media server…';
			pubPercent = 0;
			const uploaded = await media.upload(
				rendered.file,
				selectedProvider === 'none' ? undefined : selectedProvider,
				{
					pubkey: identity.current?.pk,
					purpose: destinations.length === 1 && destinations[0] === 'story' ? 'story' : 'note',
					onProgress: (p) => (pubPercent = p.percent)
				}
			);

			pubPhase = 'publishing';
			pubLabel = 'Broadcasting to relays…';
			pubPercent = 100;
			// @name → nostr:npub… so mentions notify (NIP-27) on every destination
			// (the same rewrite every other caption composer applies at submit).
			caption = rewriteMentions(caption, captionMentions);
			const finalCaption = caption.trim();
			const attachment = {
				url: uploaded.url,
				kind: uploaded.kind as 'image' | 'video',
				mimeType: uploaded.mimeType,
				bytes: uploaded.bytes,
				sha256: uploaded.sha256
			};
			for (const destination of destinations) {
				if (destination === 'bitz') {
					publishedEventId = await feed.postBitz(attachment, {
						caption: finalCaption,
						// NIP-31: the creator's description, else the derived one.
						alt: normalizeAltText(altText) ?? altSuggestion,
						sensitive,
						dim: rendered.dim,
						duration: rendered.durationSec,
						// Remix lineage rides the event (chain + meme payload +
						// attribution) exactly like the desktop studio publishes.
						extraTags: [
							...(remixSource
								? remixTagsFor(remixSource, {
										overlays,
										// Mobile cue sheet rides the remix wire like the desktop
										// studio — the next creator in the chain remixes sounds too.
										sfxCues,
										// And the color look (wire `l`) — parity with desktop.
										...(lookId !== 'none' ? { lookId, lookIntensity } : {}),
										...(!isNeutralAdjust(adjust) ? { adjust } : {}),
										// Effect tracks (wire `z`/`f`/`s`) — lineage parity:
										// a remix made here never drops the source's tracks.
										...(zoomWindows.length ? { zoomWindows } : {}),
										...(fxWindows.length ? { fxWindows } : {}),
										...(speedWindows.length ? { speedWindows } : {})
									})
								: []),
							// AI-004 provenance — only when the creator says so.
							...(aiAssisted ? [aiAssistedTag()] : []),
							// Value-split manifest (CRE-008): rides only when it validates.
							...(splitRows.length && splitCheck.ok ? splitsTagsFor(splitRows) : []),
							...rightsTagsFor(license, remixSource ? sourceCredit : '')
						],
						// Rare bitz: NIP-13 mining runs inside postBitz before the
						// sign+broadcast (desktop parity — same worker + progress).
						pow: showPow ? pow : 0,
						onPowProgress: (p) => {
							pubLabel = `Mining rare bitz · ${Math.round(
								p.hashrate
							).toLocaleString()} h/s · best ${p.best} bits`;
						},
						onPhase: (phase) => {
							if (phase === 'publishing') {
								pubLabel = 'Broadcasting to relays…';
							}
						}
					});
					publishedKind = 'bitz';
				} else if (destination === 'story') {
					const video =
						mediaKind === 'video'
							? {
									url: uploaded.url,
									mime: uploaded.mimeType,
									bytes: uploaded.bytes
								}
							: undefined;
					await stories.publish(
						finalCaption,
						mediaKind === 'image' ? [uploaded.url] : undefined,
						undefined,
						{
							alt: normalizeAltText(altText) ?? altSuggestion,
							sensitive,
							video
						}
					);
				} else {
					const noteId = await feed.post(finalCaption, {
						alt: normalizeAltText(altText) ?? altSuggestion,
						sensitive,
						attachments: [attachment]
					});
					if (!publishedEventId) {
						// Bitz link wins when both destinations posted; note is the fallback.
						publishedEventId = noteId;
						publishedKind = 'note';
					}
				}
			}
			pubPhase = 'done';
			draftWriter.clear(); // the work shipped — nothing to recover
			toasts.success('Published — your meme is live on Nostr');
			powPrefs.remember(showPow ? pow : 0);
			haptic([20, 60, 20]);
		} catch (e) {
			pubPhase = 'error';
			pubError = exportErrorMessage(e);
		}
	}

	function finishPublish() {
		// A published meme is no longer work in progress — clear the resumed
		// slot so /studio stops offering it as resumable (fresh unpublished
		// work never became a slot, so nothing to clean there).
		if (resumedSlotId) memeSlots.remove(resumedSlotId);
		resumedSlotId = null;
		resumedLabel = '';
		resumedMedia = null;
		pubPhase = 'idle';
		pubError = '';
		// Batch mode (mass production): keep the editor open and load the next
		// queued source — caption once, publish N times (desktop parity).
		if (batch.remaining > 0) {
			void stageNextQueued().then((staged) => {
				if (staged) {
					haptic(15);
					toasts.info(
						batch.remaining > 0
							? `Next meme loaded — ${batch.remaining} left in queue`
							: 'Next meme loaded — queue empty'
					);
				} else {
					(onposted ?? onexit)();
				}
			});
			return;
		}
		(onposted ?? onexit)();
	}

	/* ------------------------------------------------------------------ *
	 * Chrome config (mirrors docs/ui/editor-mode.html)
	 * ------------------------------------------------------------------ */

	const modes: { key: EditorMode; label: string }[] = [
		{ key: 'image', label: 'Image' },
		{ key: 'gif', label: 'GIF' },
		{ key: 'video', label: 'Video' }
	];

	const quickTools: {
		id: PanelId;
		icon: string;
		label: string;
		accent?: boolean;
	}[] = [
		{ id: 'meme', icon: 'i-lucide-laugh', label: 'Meme', accent: true },
		{ id: 'ai', icon: 'i-lucide-bot', label: 'AI', accent: true },
		{ id: 'text', icon: 'i-lucide-type', label: 'Text' },
		{ id: 'sticker', icon: 'i-lucide-smile-plus', label: 'Sticker' },
		{ id: 'draw', icon: 'i-lucide-pencil', label: 'Draw' },
		{ id: 'audio', icon: 'i-lucide-music', label: 'Audio' },
		{ id: 'fx', icon: 'i-lucide-sparkles', label: 'Effects' },
		{ id: 'templates', icon: 'i-lucide-layout-template', label: 'Layouts' },
		{ id: 'drafts', icon: 'i-lucide-folder-open', label: 'Drafts' }
	];

	/** Draw quick tool: one tap in — activates the surface and opens the tool
	 *  sheet so the creator immediately sees pen/color/size choices. */
	function openDrawTools() {
		drawActive = true;
		openPanel('draw');
	}

	const DRAW_TOOLS: { id: DrawingTool; icon: string; label: string }[] = [
		{ id: 'pen', icon: 'i-lucide-pen-line', label: 'Pen' },
		{ id: 'marker', icon: 'i-lucide-brush', label: 'Marker' },
		{ id: 'eraser', icon: 'i-lucide-eraser', label: 'Eraser' },
		{ id: 'line', icon: 'i-lucide-slash', label: 'Line' },
		{ id: 'arrow', icon: 'i-lucide-move-up-right', label: 'Arrow' },
		{ id: 'rectangle', icon: 'i-lucide-square', label: 'Box' },
		{ id: 'ellipse', icon: 'i-lucide-circle', label: 'Circle' }
	];

	/* Mode toolbar: every label opens EXACTLY what it says (audit 2026-08-27 —
	 * Ratio/Crop/Adjust/Background used to be five aliases for the same Canvas
	 * sheet; "Overlay" opened stickers; AI Gen was a dead toast). The Canvas
	 * sheet itself owns Format (ratio) + Background + Zoom (the crop framing). */
	const modeTools: Record<EditorMode, { icon: string; label: string; action: () => void }[]> = {
		video: [
			{ icon: 'i-lucide-frame', label: 'Canvas', action: () => openPanel('canvas') },
			{ icon: 'i-lucide-scissors', label: 'Trim', action: () => openPanel('trim') },
			{ icon: 'i-lucide-droplet', label: 'Looks', action: () => openPanel('look') },
			{ icon: 'i-lucide-type', label: 'Text', action: () => openPanel('text') },
			{ icon: 'i-lucide-sticker', label: 'Sticker', action: () => openPanel('sticker') }
		],
		image: [
			{ icon: 'i-lucide-frame', label: 'Canvas', action: () => openPanel('canvas') },
			{ icon: 'i-lucide-droplet', label: 'Looks', action: () => openPanel('look') },
			{ icon: 'i-lucide-type', label: 'Text', action: () => openPanel('text') },
			{ icon: 'i-lucide-sticker', label: 'Sticker', action: () => openPanel('sticker') },
			{ icon: 'i-lucide-pencil', label: 'Draw', action: openDrawTools }
		],
		gif: [
			{ icon: 'i-lucide-gauge', label: 'Speed', action: () => openPanel('trim') },
			{ icon: 'iconoven:gif', label: 'Library', action: () => openPanel('gif') },
			{ icon: 'i-lucide-droplet', label: 'Looks', action: () => openPanel('look') },
			{ icon: 'i-lucide-type', label: 'Text', action: () => openPanel('text') },
			{ icon: 'i-lucide-sticker', label: 'Sticker', action: () => openPanel('sticker') }
		]
	} as Record<EditorMode, { icon: string; label: string; action: () => void }[]>;

	/** Sound search (desktop parity): filters the pads and the saved library. */
	let soundQuery = $state('');
	const soundMatches = $derived.by(() => {
		const q = soundQuery.trim().toLowerCase();
		if (!q) return null;
		return {
			buckets: SFX_BUCKETS.map((bucket) => ({
				...bucket,
				ids: bucket.ids.filter((id) => SFX_LABELS[id as MemeSfxId]?.toLowerCase().includes(q))
			})).filter((bucket) => bucket.ids.length > 0),
			library: soundLibrary.list.filter((sound) => sound.label.toLowerCase().includes(q))
		};
	});

	/** Background music: one saved sound looped under the whole export. */
	let musicSoundId = $state<string | null>(null);
	let musicGain = $state(DEFAULT_BED_GAIN);
	let musicLoop = $state(true);
	const musicBed = $derived<MusicBedSettings | null>(
		musicSoundId ? { soundId: musicSoundId, gain: musicGain, loop: musicLoop } : null
	);

	/** Manual correction dials (labels shared by the Looks sheet). */
	const ADJUST_DIALS = [
		{ key: 'brightness', label: 'Brightness' },
		{ key: 'contrast', label: 'Contrast' },
		{ key: 'saturation', label: 'Saturation' }
	] as const;

	const FONT_LABELS: Record<MemeFont, string> = {
		impact: 'Impact',
		sans: 'Sans',
		serif: 'Serif',
		mono: 'Mono'
	};

	const FONT_STACKS: Record<MemeFont, string> = {
		impact: "'Impact','Haettenschweiler','Arial Narrow Bold',sans-serif",
		sans: 'var(--font-sans)',
		serif: "Georgia,'Times New Roman',serif",
		mono: 'var(--font-mono)'
	};

	/** Mirrors `paintOverlay`: (x,y) is the anchor, `translate` carries the
	 *  alignment, the outline scales with the font size in em, and the bar
	 *  follows the text colour + opacity like the export does. */
	function overlayStyle(o: MemeTextOverlay): string {
		const align = o.align ?? 'center';
		const { shiftX, origin } = captionAlignLayout(align);
		const edge = Math.max(0.01, (o.strokeWidth ?? DEFAULT_STROKE_WIDTH) / 2);
		const outline = captionOutlineColor(o);
		const shadow = o.stroke
			? `text-shadow:${CAPTION_OUTLINE_RING.map(
					([dx, dy]) => `${dx * edge}em ${dy * edge}em 0 ${outline}`
				).join(',')}, 0 0 ${edge * 3}em rgba(0,0,0,0.8);`
			: '';
		const barFill = captionBarFill(o);
		const hasText = o.text.trim().length > 0;
		const bar =
			o.bar && hasText
				? o.barFull
					? `background:${barFill}; border-radius:0; padding:${CAPTION_BAR.padY / 2}em ${CAPTION_BAR.padX}em;`
					: `background:${barFill}; border-radius:${CAPTION_BAR.radius}em; padding:${CAPTION_BAR.padY / 2}em ${CAPTION_BAR.padX}em;`
				: '';
		// Motion: the same transform/alpha the export paints (fxTransformAt). A
		// still image has no clock, so entrances render settled — a pop caption
		// at t=0 would otherwise be scale-0 and look missing.
		let motion = '';
		const fx = timelineActive ? fxTransformAt(o, Math.round(currentTime * 1000)) : null;
		const parts: string[] = [];
		if (fx) {
			const w = stageEl?.clientWidth ?? 0;
			const h = stageEl?.clientHeight ?? 0;
			if (fx.dx || fx.dy)
				parts.push(`translate(${(fx.dx * w).toFixed(2)}px, ${(fx.dy * h).toFixed(2)}px)`);
			if (fx.scale !== 1) parts.push(`scale(${fx.scale.toFixed(3)})`);
		}
		// Static rotation + fx spin, one rotate() about the block centre.
		const deg = (o.rotation ?? 0) + (fx ? (fx.rotate * 180) / Math.PI : 0);
		if (deg) parts.push(`rotate(${deg.toFixed(1)}deg)`);
		if (o.flipH) parts.push('scaleX(-1)');
		if (o.flipV) parts.push('scaleY(-1)');
		if (parts.length) motion += `transform:${parts.join(' ')};`;
		if (fx && fx.alpha < 1) motion += `opacity:${fx.alpha.toFixed(3)};`;
		const lineHeight = (o.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2);
		const fullBar = o.bar && o.barFull && hasText;
		const box = fullBar
			? `left:0; width:100%; max-width:100%; translate:0 -50%; top:${o.y * 100}%;`
			: `left:${o.x * 100}%; top:${o.y * 100}%; translate:${shiftX} -50%;`;
		return `${box} transform-origin:${origin} 50%; line-height:${lineHeight}; text-align:${align}; font-size:${o.size * 100}cqh; font-family:${FONT_STACKS[o.font]}; color:${o.color}; ${o.caps ? 'text-transform:uppercase;' : ''} ${bar} ${shadow} ${motion}`;
	}
</script>

<svelte:head>
	<title>Meme Studio · BitOS</title>
</svelte:head>

<input
	bind:this={fileInputEl}
	type="file"
	accept="image/*,video/*"
	multiple
	class="hidden"
	onchange={onFilePicked}
/>

<div
	class="relative flex h-full min-h-0 flex-col overflow-hidden bg-black text-white select-none"
	style="padding-top: env(safe-area-inset-top, 0px)"
>
	<!-- ================= 1. Canvas ================= -->
	<div
		bind:this={canvasEl}
		role="presentation"
		class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-[#141414] to-black"
		style="container-type: size"
		onpointerdown={(event) => {
			// Tap on empty canvas (not an overlay) deselects.
			if (!(event.target as HTMLElement).closest('[data-overlay]')) selectedId = null;
		}}
	>
		{#if loadingScrim}
			<!-- Async seeds (remix fetch / WIP draft restore): progress scrim over
		     the canvas so the stage never flashes half-seeded. -->
			<div
				class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80 backdrop-blur-sm"
				role="status"
				aria-live="polite"
			>
				<Icon name={loadingScrim.icon} class="size-8 animate-pulse text-warm-400" />
				<p class="px-8 text-center text-[13px] font-semibold text-white">
					{loadingScrim.kind === 'draft' ? 'Restoring' : 'Loading'} “{loadingScrim.label}”…
				</p>
				<div class="h-1.5 w-40 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
					{#if loadingScrim.kind === 'remix' && remixLoadPercent > 0}
						<div
							class="h-full rounded-full bg-warm-400 transition-[width] duration-200"
							style="width:{remixLoadPercent}%"
						></div>
					{:else}
						<div class="h-full w-1/3 animate-pulse rounded-full bg-warm-400"></div>
					{/if}
				</div>
				{#if loadingScrim.kind === 'remix'}
					<p class="text-[11px] font-medium text-white/60">
						{remixLoadPercent > 0 ? `${remixLoadPercent}%` : 'Connecting…'}
					</p>
				{/if}
			</div>
		{/if}
		<!-- Framed stage: artboard aspect + zoom/pan framing (container for
		     overlay font units too). Empty canvas sits behind everything. -->
		<div
			bind:this={stageEl}
			role="presentation"
			class="relative touch-none overflow-hidden rounded-xl border border-white/10 bg-black"
			style="aspect-ratio: {stageAspect}; width: min(100cqw, calc(100cqh * {stageAspect})); container-type: size"
			onpointerdown={onStagePointerDown}
			onpointermove={onStagePointerMove}
			onpointerup={onStagePointerUp}
			onpointercancel={onStagePointerUp}
		>
			<!-- Dissolve: the outgoing clip's tail fades out under the live frame. -->
			{#if stageDissolve && mediaUrl}
				<video
					src={mediaUrl}
					bind:this={tailVideoEl}
					muted
					playsinline
					preload="auto"
					class="pointer-events-none absolute inset-0 size-full object-cover"
					style="filter: {lookCss}; opacity: {1 - stageDissolve.coverage}"
					aria-hidden="true"
				></video>
			{/if}
			<!-- Media layer -->
			{#if mediaUrl && mediaKind === 'video'}
				<video
					bind:this={videoEl}
					src={mediaUrl}
					class="absolute inset-0 size-full object-cover"
					style="filter: {lookCss}; transform: scale({previewTransform.scale}) translate({previewCss.x}%, {previewCss.y}%)"
					playsinline
					loop
					autoplay
					onloadedmetadata={(e) => {
						mediaNatural = {
							w: e.currentTarget.videoWidth,
							h: e.currentTarget.videoHeight
						};
					}}
					ontimeupdate={(e) => {
						const v = e.currentTarget;
						currentTime = v.currentTime;
						if (clipMode && clips.length) {
							// Expert clips: play the windows in LIST order and jump over
							// every deleted range (the export does the same).
							const inside = clips.findIndex(
								(clip) =>
									v.currentTime >= clip.startSec - 0.02 && v.currentTime < clip.endSec - 0.02
							);
							if (inside >= 0) {
								activeClipIndex = inside;
								return;
							}
							if (v.paused || v.seeking) return;
							const next = clips[activeClipIndex + 1] ?? clips[0]!;
							v.currentTime = next.startSec;
							currentTime = next.startSec;
							return;
						}
						// Manual loop inside the trim window (Phase 2).
						if (trimEnd !== null && v.currentTime >= trimEnd) v.currentTime = trimStart;
						else if (v.currentTime < trimStart - 0.05) v.currentTime = trimStart;
					}}
					ondurationchange={(e) => (duration = e.currentTarget.duration || 0)}
					onplay={() => (playing = true)}
					onpause={() => (playing = false)}
				>
					<track kind="captions" />
				</video>
			{:else if mediaUrl && gif}
				<!-- Animated GIF: canvas clock (look + framing applied) — the
				     decoded frames play instead of freezing on the first. -->
				<canvas
					bind:this={gifCanvasEl}
					class="absolute inset-0 size-full object-cover"
					aria-label="Animated GIF preview"
				></canvas>
			{:else if mediaUrl}
				<img
					bind:this={imgEl}
					src={mediaUrl}
					alt="Meme source"
					draggable="false"
					style="filter: {lookCss}; transform: scale({previewTransform.scale}) translate({previewCss.x}%, {previewCss.y}%)"
					class="absolute inset-0 size-full object-cover"
					onload={(e) => {
						const img = e.currentTarget as HTMLImageElement;
						mediaNatural = {
							w: img.naturalWidth,
							h: img.naturalHeight
						};
					}}
				/>
			{/if}

			<!-- Empty state: tap to import from the camera roll -->
			{#if !mediaUrl}
				<button
					type="button"
					onclick={pickMedia}
					class="absolute inset-4 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-white/20 text-white/60 transition active:scale-[0.99]"
				>
					<span class="grid size-14 place-items-center rounded-2xl bg-white/8 backdrop-blur-md">
						<Icon name="i-lucide-image-plus" class="size-6" />
					</span>
					<span class="text-[14px] font-bold">Tap to add a photo or video</span>
					<span class="text-[11.5px] text-white/45">
						Camera roll import · no upload until you publish
					</span>
				</button>
			{/if}

			<!-- Sticker layers (Bitz Buddy / Bitzverse): draggable + pinch-scalable.
			     Sized in cqh — the same stage-height fraction the export burns. -->
			{#each renderImageLayers as layer (layer.id)}
				{#if mediaKind !== 'video' || imageOverlayVisibleAt(layer, Math.round(currentTime * 1000))}
					<img
						src={layer.src}
						alt=""
						draggable="false"
						data-overlay
						class="absolute z-[5] -translate-x-1/2 -translate-y-1/2 touch-none select-none {isMultiSelected(
							'layer',
							layer.id
						)
							? 'rounded-md ring-2 ring-primary-400'
							: selectedLayerId === layer.id
								? 'rounded-md ring-2 ring-warm-500/80'
								: ''}"
						style="left:{layer.x * 100}%; top:{layer.y * 100}%; height:{layer.size *
							100}cqh; aspect-ratio: {layer.aspect || 1}; opacity: {layer.opacity ?? 1}; transform:
						translate(-50%, -50%) rotate({layer.rotate ?? 0}deg) scaleX({layer.flipH ? -1 : 1})
						scaleY({layer.flipV ? -1 : 1});"
						onpointerdown={(e) => onLayerPointerDown(e, layer)}
						onpointermove={onLayerPointerMove}
						onpointerup={onLayerPointerUp}
						onpointercancel={onLayerPointerUp}
					/>
					{#if erasingLayerId === layer.id}
						<!-- Eraser brush: same box geometry as the image so the trail
						     lands exactly where the pixels are removed. -->
						<div
							class="absolute z-[16] touch-none"
							style="left:{layer.x * 100}%; top:{layer.y * 100}%; height:{layer.size *
								100}cqh; aspect-ratio: {layer.aspect || 1}; transform: translate(-50%, -50%)
							rotate({layer.rotate ?? 0}deg) scaleX({layer.flipH ? -1 : 1}) scaleY({layer.flipV ? -1 : 1});"
						>
							<MemeEraseSurface
								radius={eraseBrushPct / 100}
								onCommit={(stroke) => commitLayerErase(layer.id, stroke)}
							/>
						</div>
					{/if}
					{#if selectedLayerId === layer.id && erasingLayerId !== layer.id}
						<button
							type="button"
							onclick={() => removeLayer(layer.id)}
							aria-label="Delete sticker"
							class="absolute z-20 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[var(--brand-fill)] text-white shadow-lg active:scale-90"
							style="left:calc({layer.x * 100}% + {((layer.size * (layer.aspect || 1)) / 2) *
								100}cqh); top:calc({layer.y * 100}% - {(layer.size / 2) * 100}cqh);"
						>
							<Icon name="i-lucide-x" class="size-3.5" />
						</button>
					{/if}
				{/if}
			{/each}

			<!-- Crop guides: the centred 4:5 / 1:1 windows a feed re-frame keeps.
			     DOM-only and pointer-transparent — they never reach the export. -->
			{#if showCropGuides && mediaUrl}
				<div class="pointer-events-none absolute inset-0 z-[5]" aria-hidden="true">
					{#each cropGuideRects as guide (guide.id)}
						<div
							class="absolute border border-dashed border-white/75"
							style="left:{guide.left * 100}%; top:{guide.top * 100}%; width:{guide.width *
								100}%; height:{guide.height * 100}%; box-shadow: 0 0 0 9999px rgba(0,0,0,0.28);"
						>
							<span
								class="absolute -top-4 left-1 rounded-sm bg-black/70 px-1 py-px text-[9px] font-bold text-white"
								>{guide.label}</span
							>
						</div>
					{/each}
				</div>
			{/if}

			<!-- Overlay layer (draggable captions / text / stickers) — timing
			     windows gate the stage exactly like the export (`overlayVisibleAt`):
			     scrub the playhead outside the window and the caption hides live. -->
			{#each overlays as o (o.id)}
				{#if mediaKind !== 'video' && !gif ? true : overlayVisibleAt(o, Math.round(currentTime * 1000))}
					<div
						data-overlay
						class="absolute z-10 max-w-[94%] cursor-grab touch-none leading-[1.1] font-bold whitespace-pre-wrap {isStickerOverlay(
							o
						)
							? ''
							: 'px-1'} {isMultiSelected('overlay', o.id)
							? 'rounded-md ring-2 ring-primary-400'
							: selectedId === o.id
								? 'rounded-md ring-2 ring-warm-500/80'
								: ''}"
						style={overlayStyle(o)}
						onpointerdown={(e) => onOverlayPointerDown(e, o)}
						onpointermove={onOverlayPointerMove}
						onpointerup={onOverlayPointerUp}
						onpointercancel={onOverlayPointerUp}
						role="button"
						tabindex="-1"
						aria-label="Overlay: {o.text}"
					>
						{#if selectedId === o.id}
							<button
								type="button"
								onclick={() => removeOverlay(o.id)}
								aria-label="Delete overlay"
								class="absolute top-[-2.5] right-[-2.5] z-20 grid size-6 place-items-center rounded-full bg-[var(--brand-fill)] text-white shadow-lg active:scale-90"
							>
								<Icon name="i-lucide-x" class="size-3.5" />
							</button>
						{/if}
						{#if o.karaoke}
							<MemeKaraokeText
								overlay={o}
								text={o.caps ? o.text.toUpperCase() : o.text}
								atMs={Math.round(currentTime * 1000)}
							/>
						{:else}
							{o.caps ? o.text.toUpperCase() : o.text}
						{/if}
					</div>
				{/if}
			{/each}

			{#if stageDip.coverage > 0}
				<div
					class="pointer-events-none absolute inset-0 z-20"
					style="background:{stageDip.color};opacity:{stageDip.coverage}"
					aria-hidden="true"
				></div>
			{/if}

			<!-- AI proposal preview: ghost captions, never exported. -->
			{#each aiPreviewOverlays as o (o.id)}
				<div
					class="pointer-events-none absolute z-10 max-w-[94%] rounded-md border-2 border-dashed border-warm-500/70 px-1 leading-[1.1] font-bold whitespace-pre-wrap opacity-85"
					style={overlayStyle(o)}
				>
					{o.caps ? o.text.toUpperCase() : o.text}
				</div>
			{/each}

			<!-- Draw layer: the shared surface stages strokes live on the artboard
		     (pointer-events-none unless draw mode is on, so it never blocks
		     overlay drags). Drawings burn under the captions on export. -->
			<MemeDrawingSurface
				active={drawActive && !loadingScrim}
				groups={drawingGroups}
				tool={drawingTool}
				color={drawingColor}
				width={drawingWidth}
				atMs={mediaKind === 'video' ? Math.round(currentTime * 1000) : undefined}
				onAddStroke={addDrawingStroke}
			/>
		</div>

		<!-- Top controls: exit · mode switcher · undo -->
		<div class="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-3">
			<button
				type="button"
				onclick={exit}
				aria-label="Close editor"
				class="grid size-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 backdrop-blur-md transition active:scale-95"
			>
				<Icon name="i-lucide-x" class="size-5" />
			</button>

			<div
				class="flex gap-0.5 rounded-full bg-black/45 p-1 backdrop-blur-md"
				role="tablist"
				aria-label="Editor mode"
			>
				{#each modes as m (m.key)}
					<button
						type="button"
						role="tab"
						aria-selected={mode === m.key}
						onclick={() => setMode(m.key)}
						class="rounded-full px-3 py-1.5 text-[12px] font-semibold transition {mode === m.key
							? 'bg-[var(--brand-fill)] text-white shadow-lg shadow-warm-500/30'
							: 'text-white/55'}"
					>
						{m.label}
					</button>
				{/each}
			</div>

			<div class="flex shrink-0 gap-2">
				<button
					type="button"
					onclick={undo}
					aria-label="Undo"
					disabled={undoDepth === 0}
					class="grid size-10 place-items-center rounded-full border border-white/15 bg-white/10 backdrop-blur-md transition active:scale-95 disabled:opacity-40"
				>
					<Icon name="i-lucide-undo-2" class="size-5" />
				</button>
				<button
					type="button"
					onclick={redo}
					aria-label="Redo"
					disabled={redoDepth === 0}
					class="grid size-10 place-items-center rounded-full border border-white/15 bg-white/10 backdrop-blur-md transition active:scale-95 disabled:opacity-40"
				>
					<Icon name="i-lucide-redo-2" class="size-5" />
				</button>
				<button
					type="button"
					onclick={() => openPanel('publish')}
					aria-label="Publish to Nostr"
					title="Publish"
					class="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--brand-fill)] text-white shadow-lg shadow-warm-500/30 transition active:scale-95"
				>
					<Icon name="i-lucide-send" class="size-4.5" />
				</button>
			</div>
		</div>

		<!-- Multi-select toolbar: appears while Select mode is on. -->
		{#if selectMode}
			<div class="pointer-events-none absolute inset-x-0 bottom-24 z-30 flex justify-center px-4">
				<div
					class="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-2 py-1.5 backdrop-blur-md"
				>
					<span class="px-1 text-[11px] font-bold text-white/80">
						{multiCount} selected
					</span>
					<button
						type="button"
						onclick={duplicateMultiSelection}
						disabled={!multiCount}
						class="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white/85 transition active:scale-95 disabled:opacity-40"
					>
						<Icon name="i-lucide-copy" class="size-3.5" />Copy
					</button>
					<button
						type="button"
						onclick={deleteMultiSelection}
						disabled={!multiCount}
						class="flex items-center gap-1 rounded-full bg-red-500/20 px-2.5 py-1.5 text-[11px] font-bold text-red-300 transition active:scale-95 disabled:opacity-40"
					>
						<Icon name="i-lucide-trash-2" class="size-3.5" />Delete
					</button>
					<button
						type="button"
						onclick={toggleSelectMode}
						class="rounded-full bg-[var(--brand-fill)] px-2.5 py-1.5 text-[11px] font-bold text-white transition active:scale-95"
					>
						Done
					</button>
				</div>
			</div>
		{/if}

		<!-- Right quick tools. Centered in the space BELOW the top bar: the rail
		     is ~574px tall, so a plain 50% centre put its first button over the
		     Publish control on phone heights (390×844 with a video loaded left
		     Publish unreachable). Capping the height keeps the rail scrollable
		     when a short canvas can't fit every tool. -->
		<div
			class="absolute top-[calc(50%+2rem)] right-2 z-30 flex max-h-[calc(100%-4rem)] -translate-y-1/2 scrollbar-none flex-col gap-2.5 overflow-y-auto pb-1"
		>
			<button
				type="button"
				onclick={toggleSelectMode}
				aria-pressed={selectMode}
				title="Select several stickers/captions to move, copy or delete"
				class="relative flex size-12 flex-col items-center justify-center rounded-full border backdrop-blur-md transition active:scale-90 {selectMode
					? 'border-primary-400 bg-primary-500/20 text-primary-300'
					: 'border-white/15 bg-white/10 text-white'}"
			>
				<Icon name="i-lucide-box-select" class="size-5" />
				<span class="mt-0.5 text-[8px] font-bold">Select</span>
			</button>
			{#each quickTools as tool (tool.id)}
				<button
					type="button"
					onclick={() => (tool.id === 'draw' ? openDrawTools() : openPanel(tool.id))}
					class="relative flex size-12 flex-col items-center justify-center rounded-full border {tool.accent ||
					(tool.id === 'draw' && drawActive)
						? 'border-warm-500/70 bg-white/10 text-warm-500'
						: 'border-white/15 bg-white/10 text-white'} backdrop-blur-md transition active:scale-90"
					aria-pressed={tool.id === 'draw' ? drawActive : undefined}
				>
					<Icon name={tool.icon} class="size-5" />
					<span class="mt-0.5 text-[8px] font-bold">{tool.label}</span>
					{#if tool.id === 'drafts' && memeSlots.list.length}
						<span
							class="absolute -top-1 -right-1 grid size-4.5 place-items-center rounded-full bg-[var(--brand-fill)] text-[9px] font-bold text-white"
							aria-hidden="true"
						>
							{memeSlots.list.length}
						</span>
					{/if}
				</button>
			{/each}
		</div>

		<!-- Play / pause (any media with a clock: video + animated GIF bases —
	         the GIF canvas clock freezes on pause, same as the element). -->
		{#if timelineActive}
			{@const isPlaying = gif ? gifPlaying : playing}
			<button
				type="button"
				onclick={togglePlay}
				aria-label={isPlaying ? 'Pause' : 'Play'}
				class="absolute z-20 grid size-14 place-items-center rounded-full border border-white/15 bg-white/10 text-2xl backdrop-blur-md transition active:scale-95 {isPlaying
					? 'opacity-0 transition-opacity hover:opacity-100'
					: ''}"
			>
				<Icon
					name={isPlaying ? 'i-lucide-pause' : 'i-lucide-play'}
					class="size-6 {isPlaying ? '' : 'ml-0.5'}"
				/>
			</button>
		{/if}
	</div>

	<!-- ================= 2. Timeline (GIF + Video) ================= -->
	{#if timelineActive}
		<section
			class="flex shrink-0 flex-col gap-2 border-t border-white/10 bg-[#0d0d0d] px-3 py-2.5 {tracksOpen
				? ''
				: mediaKind === 'video'
					? 'h-[9.375rem] justify-between'
					: 'h-[7.5rem] justify-between'}"
			aria-label="Timeline"
		>
			<!-- Header row: [transport] —— [time] —— [sound · tracks]. -->
			<div class="flex items-center justify-between gap-2 px-0.5">
				<!-- Transport: nudge / play-pause / stop — parking the playhead
				     precisely is how sound cues, FX windows, zoom punches and
				     speed ramps land on the beat. -->
				<div
					class="flex shrink-0 items-center gap-0.5 rounded-full bg-black/40 p-0.5"
					role="group"
					aria-label="Transport"
				>
					<button
						type="button"
						onclick={() => nudgePlayhead(-0.5)}
						aria-label="Step back 0.5 seconds"
						title="Step back 0.5s — park the playhead before dropping an effect"
						class="grid size-6 place-items-center rounded-full text-white/60 transition hover:text-white active:scale-90"
					>
						<Icon name="i-lucide-chevrons-left" class="size-3.5" />
					</button>
					<button
						type="button"
						onclick={togglePlay}
						aria-label={(gif ? gifPlaying : playing) ? 'Pause' : 'Play'}
						title="Play / pause"
						class="grid size-6 place-items-center rounded-full bg-warm-500/20 text-warm-400 transition active:scale-90"
					>
						<Icon
							name={(gif ? gifPlaying : playing) ? 'i-lucide-pause' : 'i-lucide-play'}
							class="size-3.5 {(gif ? gifPlaying : playing) ? '' : 'ml-0.5'}"
						/>
					</button>
					<button
						type="button"
						onclick={stopPlayback}
						aria-label="Stop and rewind"
						title="Stop — rewind to the window start"
						class="grid size-6 place-items-center rounded-full text-white/60 transition hover:text-white active:scale-90"
					>
						<Icon name="i-lucide-square" class="size-3" />
					</button>
					<button
						type="button"
						onclick={() => nudgePlayhead(0.5)}
						aria-label="Step forward 0.5 seconds"
						title="Step forward 0.5s"
						class="grid size-6 place-items-center rounded-full text-white/60 transition hover:text-white active:scale-90"
					>
						<Icon name="i-lucide-chevrons-right" class="size-3.5" />
					</button>
				</div>
				<span
					class="min-w-0 flex-1 text-center font-mono text-[10px] text-warm-500 tabular-nums"
					title="Playhead · mm:ss.frames at {exportSettings.fps}fps"
				>
					{formatTimecode(currentTime, exportSettings.fps)}
					<span class="text-white/40">/ {fmtTime(duration)}</span>
				</span>
				<span class="flex shrink-0 items-center gap-1.5">
					<!-- Preview sound (desktop parity): unmutes the stage video AND
					     fires sound cues live as the playhead crosses them. -->
					{#if sfxCues.length || mediaKind === 'video'}
						<button
							type="button"
							onclick={togglePreviewSound}
							aria-pressed={previewSoundOn}
							aria-label={previewSoundOn ? 'Mute preview' : 'Unmute preview'}
							title={previewSoundOn ? 'Preview sound on' : 'Preview sound off'}
							class="flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-sans text-[9px] font-bold transition active:scale-90 {previewSoundOn
								? 'bg-warm-500/20 text-warm-400'
								: 'text-white/55 hover:text-white'}"
						>
							<Icon
								name={previewSoundOn ? 'i-lucide-volume-2' : 'i-lucide-volume-x'}
								class="size-3"
							/>
							{previewSoundOn ? 'Sound' : 'Muted'}
						</button>
					{/if}
					{#if overlays.length || imageLayers.length || sfxCues.length}
						<button
							type="button"
							onclick={() => (tracksOpen = !tracksOpen)}
							aria-pressed={tracksOpen}
							aria-label={tracksOpen ? 'Hide tracks' : 'Show tracks'}
							title="Track editor"
							class="flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-sans text-[9px] font-bold text-white/55 transition hover:text-white active:scale-90"
						>
							<Icon name="i-lucide-list" class="size-3" />
							Tracks
							<Icon
								name={tracksOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up'}
								class="size-3"
							/>
						</button>
					{/if}
				</span>
			</div>
			<div
				class="relative h-14 touch-none overflow-hidden rounded-lg bg-white/8"
				role="slider"
				tabindex="0"
				aria-label="Playhead position"
				aria-valuemin="0"
				aria-valuemax={Math.round(duration)}
				aria-valuenow={Math.round(currentTime)}
				onkeydown={onTimelineKeydown}
				onpointerdown={onTimelinePointerDown}
				onpointermove={onTimelinePointerMove}
				onpointerup={onTimelinePointerUp}
				onpointercancel={onTimelinePointerUp}
			>
				<!-- Source strip (whole clip) + the trim window shaded over it:
				     cuts at the playhead (Keep ◀/▶) resize this window live, and
				     the export burns exactly what stays lit. -->
				<div
					class="h-full bg-gradient-to-r from-warm-500/35 via-warm-500/20 to-warm-500/35"
					style={mediaUrl
						? `background-image:url('${mediaUrl}');background-size:auto 100%;background-repeat:repeat-x`
						: ''}
				></div>
				<div
					class="pointer-events-none absolute inset-y-0 left-0 bg-black/60 backdrop-grayscale"
					style="width:{duration > 0 ? Math.min(100, (trimStart / duration) * 100) : 0}%"
					aria-hidden="true"
				></div>
				<div
					class="pointer-events-none absolute inset-y-0 right-0 bg-black/60 backdrop-grayscale"
					style="width:{duration > 0
						? 100 - Math.max(0, Math.min(100, ((trimEnd ?? duration) / duration) * 100))
						: 100}%"
					aria-hidden="true"
				></div>
				<!-- Expert clips: cut ranges inside the envelope are dead space —
				     the same shading as the trim edges, so the strip matches what
				     plays and what exports. -->
				{#each clipGaps as gap, gapIndex (gapIndex)}
					<div
						class="pointer-events-none absolute inset-y-0 bg-black/60 backdrop-grayscale"
						style="left:{duration > 0
							? Math.min(100, (gap.start / duration) * 100)
							: 0}%; width:{duration > 0
							? Math.max(
									0,
									Math.min(
										100 - (gap.start / duration) * 100,
										((gap.end - gap.start) / duration) * 100
									)
								)
							: 0}%"
						aria-hidden="true"
					></div>
				{/each}
				<!-- Effect-track markers (pointer-events-none — scrub owns the strip):
				     FX windows (primary), zoom punches (cyan), speed ramps (amber). -->
				{#each fxWindows as win (win.startMs + '-' + win.endMs + '-' + win.fx)}
					{@const l = duration > 0 ? (win.startMs / 1000 / duration) * 100 : 0}
					{@const w = duration > 0 ? ((win.endMs - win.startMs) / 1000 / duration) * 100 : 0}
					<span
						class="pointer-events-none absolute top-0.5 h-1.5 rounded-full bg-primary-500/80"
						style="left:{l}%; width:{Math.max(1.5, w)}%"
						title="FX · {win.fx}"
					></span>
				{/each}
				{#each zoomWindows as win (win.startMs + '-' + win.endMs)}
					{@const l = duration > 0 ? (win.startMs / 1000 / duration) * 100 : 0}
					{@const w = duration > 0 ? ((win.endMs - win.startMs) / 1000 / duration) * 100 : 0}
					<span
						class="pointer-events-none absolute top-3 h-1 rounded-full bg-cyan-400/70"
						style="left:{l}%; width:{Math.max(1.5, w)}%"
						title="Zoom punch"
					></span>
				{/each}
				{#each speedWindows as win (win.startMs + '-' + win.endMs)}
					{@const l = duration > 0 ? (win.startMs / 1000 / duration) * 100 : 0}
					{@const w = duration > 0 ? ((win.endMs - win.startMs) / 1000 / duration) * 100 : 0}
					<span
						class="pointer-events-none absolute top-4.5 h-1 rounded-full bg-amber-400/70"
						style="left:{l}%; width:{Math.max(1.5, w)}%"
						title="Speed ramp"
					></span>
				{/each}
				<div
					class="pointer-events-none absolute inset-y-0 w-0.5 bg-warm-500"
					style="left:{playheadPct}%"
				>
					<div class="-mt-1.5 -ml-1.25 size-3 rounded-full bg-warm-500 shadow"></div>
				</div>
				{#each sfxCues as cue (cue.id)}
					{@const pct = duration > 0 ? Math.min(100, (cue.atMs / 1000 / duration) * 100) : 0}
					<span
						class="pointer-events-none absolute bottom-0.5 size-2.5 -translate-x-1/2 rounded-full bg-primary-400 ring-1 ring-black/60"
						style="left:{pct}%"
						title="Sound cue"
					></span>
				{/each}
			</div>
			<!-- Track rows (the desktop timeline's mobile slice): captions, sticker
			     layers and sound cues on the strip's time scale — tap a segment to
			     select it and open its style sheet. -->
			{#if tracksOpen}
				<div class="flex flex-col gap-1">
					{#if overlays.length}
						<div class="flex items-center gap-1.5">
							<span
								class="w-12 shrink-0 text-[8.5px] font-bold tracking-wide text-white/40 uppercase"
								>Text</span
							>
							<div class="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-white/5">
								{#each overlays as o (o.id)}
									{@const startMs = o.startMs ?? 0}
									{@const endMs = o.endMs ?? duration * 1000}
									{@const left = duration > 0 ? (startMs / 1000 / duration) * 100 : 0}
									{@const width = duration > 0 ? ((endMs - startMs) / 1000 / duration) * 100 : 100}
									<button
										type="button"
										onclick={() => {
											selectedId = o.id;
											openEdit(o.id);
										}}
										title={o.text}
										class="absolute inset-y-0.5 overflow-hidden rounded px-1 text-left text-[8.5px] font-bold whitespace-nowrap transition active:scale-95 {selectedId ===
										o.id
											? 'bg-warm-500/60 text-white'
											: 'bg-warm-500/25 text-white/75'}"
										style="left:{left}%; width:{Math.max(4, width)}%"
									>
										{o.text}
									</button>
								{/each}
							</div>
						</div>
					{/if}
					{#if imageLayers.length}
						<div class="flex items-center gap-1.5">
							<span
								class="w-12 shrink-0 text-[8.5px] font-bold tracking-wide text-white/40 uppercase"
								>Stickers</span
							>
							<div class="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-white/5">
								{#each renderImageLayers as layer (layer.id)}
									{@const startMs = layer.startMs ?? 0}
									{@const endMs = layer.endMs ?? duration * 1000}
									{@const left = duration > 0 ? (startMs / 1000 / duration) * 100 : 0}
									{@const width = duration > 0 ? ((endMs - startMs) / 1000 / duration) * 100 : 100}
									<button
										type="button"
										onclick={() => {
											selectedLayerId = layer.id;
											openLayerEdit(layer.id);
										}}
										title="Sticker layer"
										class="absolute inset-y-0.5 overflow-hidden rounded px-1 text-left text-[8.5px] font-bold whitespace-nowrap transition active:scale-95 {selectedLayerId ===
										layer.id
											? 'bg-primary-500/60 text-white'
											: 'bg-primary-500/25 text-white/75'}"
										style="left:{left}%; width:{Math.max(4, width)}%"
									>
										sticker
									</button>
								{/each}
							</div>
						</div>
					{/if}
					{#if sfxCues.length}
						<div class="flex items-center gap-1.5">
							<span
								class="w-12 shrink-0 text-[8.5px] font-bold tracking-wide text-white/40 uppercase"
								>Sounds</span
							>
							<div class="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-white/5">
								{#each sfxCues as cue (cue.id)}
									{@const left = duration > 0 ? (cue.atMs / 1000 / duration) * 100 : 0}
									<button
										type="button"
										onclick={() => {
											if (cue.sfx === CUSTOM_SOUND_KEY && cue.soundId) {
												const sound = soundLibrary.list.find((s) => s.id === cue.soundId);
												if (sound) previewSound(sound);
												return;
											}
											previewSfx(cue.sfx as MemeSfxId);
										}}
										title={cueLabel(cue)}
										class="absolute top-1 bottom-1 w-2.5 -translate-x-1/2 rounded-full bg-primary-400/80 transition active:scale-90"
										style="left:{left}%"
									></button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}
			{#if mediaKind === 'video'}
				<!-- Cut & window actions (video): contiguous non-destructive cuts at
			     the playhead (exactly what the export burns), the window reset,
			     and the Trim & speed sheet. -->
				<div class="flex items-center justify-around text-white/60 [&>button]:py-0.5">
					<button
						type="button"
						class="flex flex-col items-center gap-0.5 text-[9px] font-semibold transition active:scale-90"
						onclick={() => cutAtPlayhead('before')}
						title="Cut here — keep the start of the video"
					>
						<Icon name="i-lucide-scissors" class="text-[14px]" />Keep ◀
					</button>
					<button
						type="button"
						class="flex flex-col items-center gap-0.5 text-[9px] font-semibold transition active:scale-90"
						onclick={() => cutAtPlayhead('after')}
						title="Cut here — keep the end of the video"
					>
						<Icon name="i-lucide-scissors" class="text-[14px]" />Keep ▶
					</button>
					<button
						type="button"
						class="flex flex-col items-center gap-0.5 text-[9px] font-semibold transition active:scale-90"
						onclick={() => {
							trimStart = 0;
							trimEnd = null;
							playbackRate = 1;
							toasts.info('Window reset to the full clip');
							haptic();
						}}
						title="Reset the trim window to the full clip"
					>
						<Icon name="i-lucide-rotate-ccw" class="text-[14px]" />Reset
					</button>
					<button
						type="button"
						class="flex flex-col items-center gap-0.5 text-[9px] font-semibold transition active:scale-90"
						onclick={() => openPanel('trim')}
						title="Trim & speed sheet"
					>
						<Icon name="i-lucide-timer" class="text-[14px]" />Speed
					</button>
					<button
						type="button"
						class="flex flex-col items-center gap-0.5 text-[9px] font-semibold transition active:scale-90"
						onclick={() => openPanel('audio')}
						title="Sound cues"
					>
						<Icon name="i-lucide-music" class="text-[14px]" />Sounds
					</button>
				</div>
			{/if}
		</section>
	{/if}

	<!-- ================= 2b. Batch queue strip (mass production) =================
	     Multi-picked sources wait in line; publish or Skip loads the next
	     (caption layout stays — normalized coords are media-agnostic). -->
	{#if batch.remaining > 0}
		<section
			class="flex h-14 shrink-0 items-center gap-2 border-t border-warm-500/25 bg-warm-500/10 px-3"
			aria-label="Batch queue"
		>
			<span class="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-warm-400">
				<Icon name="i-lucide-list-video" class="size-4" />
				{batch.remaining} queued
			</span>
			<div class="flex min-w-0 flex-1 scrollbar-thin gap-1.5 overflow-x-auto">
				{#each batch.remainingItems as item, index (item.id)}
					{@const thumb = queueThumbUrls.get(item.id)}
					<span
						class="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-black/35 pr-2 pl-1"
						title={item.label}
					>
						<span
							class="grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-white/10"
							aria-hidden="true"
						>
							{#if thumb}
								<img src={thumb} alt="" class="size-full object-cover" />
							{:else if item.file && item.file.type.startsWith('video/')}
								<Icon name="i-lucide-film" class="size-3.5 text-white/50" />
							{:else if item.file?.type === 'image/gif'}
								<Icon name="iconoven:gif" class="size-3.5 text-white/50" />
							{:else}
								<Icon name="i-lucide-image" class="size-3.5 text-white/50" />
							{/if}
						</span>
						<span class="max-w-24 truncate text-[10.5px] font-semibold text-white/80">
							{index === 0 ? 'Next · ' : ''}{item.label}
						</span>
					</span>
				{/each}
			</div>
			<button
				type="button"
				onclick={() => void stageNextQueued().then((staged) => staged && haptic())}
				aria-label="Skip to the next queued clip"
				title="Skip to “{batch.peekLabel}”"
				class="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-warm-400 transition active:scale-90"
			>
				<Icon name="i-lucide-skip-forward" class="size-4" />
			</button>
			<button
				type="button"
				onclick={clearQueue}
				aria-label="Clear the batch queue"
				class="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/60 transition hover:text-[var(--tone-error-text,#ef4444)] active:scale-90"
			>
				<Icon name="i-lucide-x" class="size-4" />
			</button>
		</section>
	{/if}

	<!-- ================= 3. Mode toolbar ================= -->
	<div
		class="flex h-[4.5rem] shrink-0 items-center justify-around border-t border-white/10 bg-black px-2"
		style="padding-bottom: env(safe-area-inset-bottom, 0px)"
	>
		{#each modeTools[mode] as tool (tool.label)}
			<button
				type="button"
				onclick={tool.action}
				class="flex flex-col items-center gap-1 text-[10px] font-semibold text-white/60 transition active:scale-95"
			>
				<Icon name={tool.icon} class="text-[20px]" />
				{tool.label}
			</button>
		{/each}
	</div>

	<!-- ================= 4. Bottom sheets (URL-driven) ================= -->
	<StudioSheet
		open={panel === 'ai'}
		title="Studio AI"
		icon="i-lucide-bot"
		onclose={closeSheet}
		sheetClass="max-h-[86%]"
		bodyClass="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-0 pb-3"
	>
		<StudioAiPanel context={aiContext} host={aiHost} />
	</StudioSheet>
	<StudioSheet
		open={panel === 'meme'}
		title="Meme generator"
		icon="i-lucide-laugh"
		onclose={closeSheet}
	>
		<div class="flex flex-col gap-3">
			<input
				bind:value={memeTop}
				type="text"
				placeholder="TOP TEXT"
				class="w-full rounded-lg bg-[var(--ui-bg-muted)] p-3 text-center text-xl font-bold tracking-wider uppercase ring-warm-500/60 outline-none focus:ring-2"
				style="font-family:{FONT_STACKS[memeFont]}"
			/>
			<input
				bind:value={memeBottom}
				type="text"
				placeholder="BOTTOM TEXT"
				class="w-full rounded-lg bg-[var(--ui-bg-muted)] p-3 text-center text-xl font-bold tracking-wider uppercase ring-warm-500/60 outline-none focus:ring-2"
				style="font-family:{FONT_STACKS[memeFont]}"
			/>
			<div class="flex gap-2">
				{#each Object.entries(FONT_STACKS) as [font, stack] (font)}
					<button
						type="button"
						onclick={() => (memeFont = font as MemeFont)}
						class="flex-1 rounded-lg bg-[var(--ui-bg-accented)] py-2 text-sm transition {memeFont ===
						font
							? 'ring-2 ring-warm-500'
							: ''}"
						style="font-family:{stack}"
					>
						{FONT_LABELS[font as MemeFont]}
					</button>
				{/each}
			</div>
			<button
				type="button"
				onclick={addMemePair}
				disabled={!memeTop.trim() && !memeBottom.trim()}
				class="w-full rounded-full bg-[var(--brand-fill)] py-3 text-[14px] font-bold text-white transition active:scale-[0.98] disabled:opacity-40"
			>
				Add to canvas
			</button>
		</div>
	</StudioSheet>

	<StudioSheet open={panel === 'text'} title="Add text" icon="i-lucide-type" onclose={closeSheet}>
		<div class="flex flex-col gap-3">
			<textarea
				bind:value={freeText}
				placeholder="Type something…"
				class="h-20 w-full resize-none rounded-lg bg-[var(--ui-bg-muted)] p-3 text-[15px] ring-warm-500/60 outline-none focus:ring-2"
			></textarea>
			<button
				type="button"
				onclick={addFreeText}
				disabled={!freeText.trim()}
				class="w-full rounded-full bg-[var(--brand-fill)] py-3 text-[14px] font-bold text-white transition active:scale-[0.98] disabled:opacity-40"
			>
				Add text
			</button>
		</div>
	</StudioSheet>

	<StudioSheet
		open={panel === 'sticker'}
		title="Stickers"
		icon="i-lucide-smile-plus"
		onclose={closeSheet}
	>
		<div class="flex flex-col gap-4">
			<!-- Recents (shared store with the desktop hub). -->
			{#if stickerRecents.list.length}
				<div>
					<div class="mb-1.5 flex items-center justify-between">
						<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
							Recent
						</p>
						<button
							type="button"
							onclick={() => stickerRecents.clear()}
							class="text-[10px] font-bold text-[var(--ui-text-muted)] uppercase active:scale-95"
						>
							Clear
						</button>
					</div>
					<div class="flex gap-2 overflow-x-auto pb-1">
						{#each stickerRecents.list as recent (recent.kind === 'glyph' ? `g:${recent.value}` : `i:${recent.url}`)}
							<button
								type="button"
								onclick={() => useRecent(recent)}
								title={recent.kind === 'glyph' ? `Add ${recent.value}` : `Add ${recent.name}`}
								class="grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--ui-bg-accented)] transition active:scale-90"
							>
								{#if recent.kind === 'glyph'}
									<span class="text-2xl leading-none">{recent.value}</span>
								{:else}
									<img
										src={recent.url}
										alt={recent.name}
										loading="lazy"
										class="size-8 object-contain"
									/>
								{/if}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Search the curated packs. -->
			<div class="flex items-center gap-2 rounded-full bg-[var(--ui-bg-accented)] px-3 py-2">
				<Icon name="i-lucide-search" class="size-4 shrink-0 text-[var(--ui-text-muted)]" />
				<input
					type="search"
					bind:value={stickerQuery}
					placeholder="Search stickers — rocket, fire, moon…"
					aria-label="Search stickers"
					class="w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--ui-text-muted)]"
				/>
				{#if stickerQuery}
					<button
						type="button"
						onclick={() => (stickerQuery = '')}
						aria-label="Clear sticker search"
						class="grid size-5 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] active:scale-90"
					>
						<Icon name="i-lucide-x" class="size-3.5" />
					</button>
				{/if}
			</div>

			{#if stickerQuery.trim()}
				{#if stickerResults.length}
					<div class="grid grid-cols-4 gap-2">
						{#each stickerResults as emoji (emoji)}
							<button
								type="button"
								onclick={() => pickGlyph(emoji)}
								aria-label={`Add ${emoji} sticker`}
								class="rounded-lg bg-[var(--ui-bg-accented)] py-2.5 text-3xl transition active:scale-90"
							>
								{emoji}
							</button>
						{/each}
					</div>
				{:else}
					<p class="py-4 text-center text-[12.5px] text-[var(--ui-text-muted)]">
						Nothing matches “{stickerQuery.trim()}”.
					</p>
				{/if}
			{:else}
				{#each STICKER_PACKS as pack (pack.id)}
					<div>
						<p
							class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
						>
							{pack.label}
						</p>
						<div class="grid grid-cols-4 gap-2">
							{#each pack.stickers as emoji (emoji)}
								<button
									type="button"
									onclick={() => pickGlyph(emoji)}
									class="rounded-lg bg-[var(--ui-bg-accented)] py-2.5 text-3xl transition active:scale-90"
								>
									{emoji}
								</button>
							{/each}
						</div>
					</div>
				{/each}
			{/if}

			<!-- Bitz Buddy figures + Bitzverse props (shared catalogs): drop as
			     draggable sticker layers on the shared MemeImageOverlay schema. -->
			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Bitz buddies
				</p>
				<div class="grid grid-cols-4 gap-2">
					{#each BUDDY_FIGURES as figure (figure.id)}
						<button
							type="button"
							onclick={() => pickBuddy(figure)}
							title="Add {figure.label}"
							class="flex flex-col items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] px-1 py-2 transition active:scale-90"
						>
							<img src={figure.src} alt="" class="size-8" draggable="false" />
							<span class="text-[9px] leading-tight font-bold text-[var(--ui-text)]">
								{figure.emoji}
								{figure.label}
							</span>
						</button>
					{/each}
				</div>
			</div>

			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Bitzverse
				</p>
				<div class="grid grid-cols-4 gap-2">
					{#each BITZVERSE_PROPS as prop (prop.id)}
						<button
							type="button"
							onclick={() => pickBuddy(prop)}
							title="Add {prop.label}"
							class="flex flex-col items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] px-1 py-2 transition active:scale-90"
						>
							<img src={prop.src} alt="" class="size-8" draggable="false" />
							<span class="text-[9px] leading-tight font-bold text-[var(--ui-text)]">
								{prop.emoji}
								{prop.label}
							</span>
						</button>
					{/each}
				</div>
			</div>

			<!-- GIF stickers (desktop parity): animated transparent cut-outs from
			     the shared Giphy picker — sized by a segmented control so the
			     sheet never needs a second trip to the GIF Library panel. -->
			<div>
				<div class="mb-1.5 flex items-center justify-between gap-2">
					<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						GIF stickers
					</p>
					<p class="text-[10px] font-semibold text-[var(--ui-text-muted)]">
						{imageLayers.length}/24 layers
					</p>
				</div>
				<div class="h-[44vh]">
					<GifPicker
						variant="inline"
						multiple
						onpick={(gif) => pickGif(gif)}
						onpickmany={(gifs) => {
							for (let i = gifs.length - 1; i >= 0; i--) {
								stickerRecents.record({
									kind: 'image',
									url: gifs[i]!.url,
									name: gifs[i]!.title ?? 'gif'
								});
							}
							for (const gif of gifs) addGifLayer(gif);
						}}
					/>
				</div>
			</div>
		</div>
	</StudioSheet>

	<!-- Edit overlay style sheet (`?edit=<id>` — tap a selected overlay). -->
	<StudioSheet open={!!editing} title="Edit overlay" icon="i-lucide-pen-line" onclose={closeSheet}>
		{#if editing}
			<div class="flex flex-col gap-4">
				<textarea
					value={editing.text}
					oninput={(e) => patchOverlay(editing.id, { text: e.currentTarget.value })}
					placeholder="Caption text…"
					class="h-20 w-full resize-none rounded-lg bg-[var(--ui-bg-muted)] p-3 text-[15px] ring-warm-500/60 outline-none focus:ring-2"
					style="font-family:{FONT_STACKS[editing.font]}; color:{editing.color}"></textarea>

				<!-- Color swatches (same palette as the desktop studio). -->
				<div class="flex flex-wrap items-center gap-2">
					{#each MEME_COLORS as color (color)}
						<button
							type="button"
							aria-label="Color {color}"
							onclick={() => patchOverlay(editing.id, { color })}
							class="size-8 rounded-full border-2 transition active:scale-90 {editing.color ===
							color
								? 'border-warm-500 ring-2 ring-warm-500/60'
								: 'border-[var(--ui-border-muted)]'}"
							style="background:{color}"
						></button>
					{/each}
				</div>

				<!-- Font chips. -->
				<div class="flex gap-2">
					{#each Object.entries(FONT_STACKS) as [font, stack] (font)}
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { font: font as MemeFont })}
							aria-pressed={editing.font === font}
							class="flex-1 rounded-lg bg-[var(--ui-bg-accented)] py-2 text-sm transition {editing.font ===
							font
								? 'ring-2 ring-warm-500'
								: ''}"
							style="font-family:{stack}"
						>
							{FONT_LABELS[font as MemeFont]}
						</button>
					{/each}
				</div>

				<!-- Size. -->
				<label class="flex flex-col gap-1.5">
					<span class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						Size · {Math.round(editing.size * 100)}%
					</span>
					<input
						type="range"
						min="4"
						max="22"
						step="1"
						value={Math.round(editing.size * 100)}
						oninput={(e) => patchOverlay(editing.id, { size: Number(e.currentTarget.value) / 100 })}
						class="accent-warm-500"
					/>
				</label>
				<label class="flex items-center gap-2">
					<span class="w-16 shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
						Spacing
					</span>
					<input
						type="range"
						min="0.85"
						max="1.8"
						step="0.02"
						value={editing.lineHeight ?? DEFAULT_LINE_HEIGHT}
						oninput={(e) => patchOverlay(editing.id, { lineHeight: Number(e.currentTarget.value) })}
						aria-label="Line spacing"
						aria-valuetext={`${(editing.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2)}×`}
						class="min-w-0 flex-1 accent-warm-500"
					/>
					<span
						class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
					>
						{(editing.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2)}×
					</span>
				</label>

				<!-- One-tap looks (same list as the desktop caption row). Style
				     only: placement, text and timing survive a preset. -->
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Style
					</p>
					<div class="flex gap-1.5" role="group" aria-label="Caption style presets">
						{#each CAPTION_PRESETS as preset (preset.id)}
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, captionPresetPatch(preset, editing))}
								title={preset.hint}
								aria-label={`Apply ${preset.label} style`}
								class="flex-1 rounded-full bg-[var(--ui-bg-accented)] px-1.5 py-2 text-[11.5px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>

				<!-- Placement presets (shared safe-area slots). Dragging on the
				     stage still does the fine work; this is the one-tap start. -->
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Position
					</p>
					<div class="flex gap-2" role="group" aria-label="Caption position">
						{#each CAPTION_POSITIONS as preset (preset.id)}
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, { y: preset.y })}
								aria-pressed={Math.abs(editing.y - preset.y) < 0.04}
								class="flex-1 rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {Math.abs(
									editing.y - preset.y
								) < 0.04
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>

				<!-- Static rotation about the block centre (canvas + stage agree). -->
				<div>
					<div class="mb-1.5 flex items-baseline justify-between gap-2">
						<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
							Rotate
						</p>
						<span class="font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums">
							{editing.rotation ?? 0}°
						</span>
					</div>
					<div class="flex items-center gap-2" role="group" aria-label="Caption rotation">
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { rotation: (editing.rotation ?? 0) - 15 })}
							disabled={(editing.rotation ?? 0) <= -180}
							aria-label="Rotate 15 degrees counter-clockwise"
							class="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--ui-bg-accented)] text-[var(--ui-text)] transition active:scale-90 disabled:opacity-40"
						>
							<Icon name="i-lucide-rotate-ccw" class="size-4" />
						</button>
						<input
							type="range"
							min="-180"
							max="180"
							step="1"
							value={editing.rotation ?? 0}
							oninput={(e) => patchOverlay(editing.id, { rotation: Number(e.currentTarget.value) })}
							aria-label="Caption rotation degrees"
							class="min-w-0 flex-1 accent-warm-500"
						/>
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { rotation: (editing.rotation ?? 0) + 15 })}
							disabled={(editing.rotation ?? 0) >= 180}
							aria-label="Rotate 15 degrees clockwise"
							class="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--ui-bg-accented)] text-[var(--ui-text)] transition active:scale-90 disabled:opacity-40"
						>
							<Icon name="i-lucide-rotate-cw" class="size-4" />
						</button>
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { rotation: 0 })}
							disabled={!(editing.rotation ?? 0)}
							aria-label="Reset caption rotation"
							class="shrink-0 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text)] transition active:scale-95 disabled:opacity-40"
						>
							0°
						</button>
					</div>
				</div>

				<!-- Mirror (novelty lettering) about the same anchor. -->
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Mirror
					</p>
					<div class="flex gap-2" role="group" aria-label="Caption mirror">
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { flipH: !editing.flipH })}
							aria-pressed={!!editing.flipH}
							class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {editing.flipH
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
						>
							<Icon name="i-lucide-flip-horizontal" class="size-3.5" /> Horizontal
						</button>
						<button
							type="button"
							onclick={() => patchOverlay(editing.id, { flipV: !editing.flipV })}
							aria-pressed={!!editing.flipV}
							class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {editing.flipV
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
						>
							<Icon name="i-lucide-flip-vertical" class="size-3.5" /> Vertical
						</button>
					</div>
				</div>

				<!-- Alignment (canvas textAlign semantics: x is the anchor). -->
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Align
					</p>
					<div class="flex gap-2" role="group" aria-label="Caption alignment">
						{#each CAPTION_ALIGNS as value (value)}
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, { align: value })}
								aria-pressed={(editing.align ?? 'center') === value}
								aria-label={`Align ${value}`}
								class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {(editing.align ??
									'center') === value
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								<Icon name={`i-lucide-align-${value}`} class="size-3.5" />
								{value}
							</button>
						{/each}
					</div>
				</div>

				<!-- Style toggles. -->
				<div class="flex gap-2">
					<button
						type="button"
						onclick={() => patchOverlay(editing.id, { stroke: !editing.stroke })}
						aria-pressed={editing.stroke}
						class="flex-1 rounded-full py-2 text-[12px] font-bold transition {editing.stroke
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						Outline
					</button>
					<button
						type="button"
						onclick={() => patchOverlay(editing.id, { bar: !editing.bar })}
						aria-pressed={editing.bar}
						class="flex-1 rounded-full py-2 text-[12px] font-bold transition {editing.bar
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						Bar
					</button>
					<button
						type="button"
						onclick={() => patchOverlay(editing.id, { caps: !editing.caps })}
						class="flex-1 rounded-full py-2 text-[12px] font-bold uppercase transition {editing.caps
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						caps
					</button>
				</div>

				<!-- Karaoke: words light up one at a time across the caption's
					     window. Mobile has no caption timing UI, so switching it on
					     starts the window at the playhead and paces it by word count. -->
				<div>
					<button
						type="button"
						onclick={() => {
							if (editing.karaoke) {
								patchOverlay(editing.id, { karaoke: false });
								return;
							}
							patchOverlay(editing.id, {
								karaoke: true,
								...suggestedKaraokeWindow(
									editing.text,
									editing.startMs ?? Math.round(currentTime * 1000),
									editing.endMs
								)
							});
						}}
						aria-pressed={!!editing.karaoke}
						aria-label="Karaoke captions"
						class="w-full rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {editing.karaoke
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						Karaoke words
					</button>
					{#if editing.karaoke}
						<div class="mt-2 flex items-center gap-2">
							<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)]">Sung</span>
							{#each KARAOKE_COLORS as color (color)}
								<button
									type="button"
									onclick={() => patchOverlay(editing.id, { karaokeColor: color })}
									aria-pressed={(editing.karaokeColor ?? DEFAULT_KARAOKE_COLOR) === color}
									aria-label={`Karaoke highlight ${color}`}
									class="size-6 rounded-full border border-black/20 transition active:scale-90 {(editing.karaokeColor ??
										DEFAULT_KARAOKE_COLOR) === color
										? 'ring-2 ring-warm-500 ring-offset-2 ring-offset-[var(--ui-bg)]'
										: ''}"
									style={`background:${color}`}
								></button>
							{/each}
							<span class="ml-auto text-[9.5px] font-semibold text-[var(--ui-text-muted)]">
								{editing.startMs !== undefined
									? `${(editing.startMs / 1000).toFixed(1)}–${editing.endMs !== undefined ? (editing.endMs / 1000).toFixed(1) : 'end'}s`
									: 'set a window'}
							</span>
						</div>
					{/if}
				</div>

				<!-- Motion: the same entrance/loop effects the desktop caption row
					     offers (pop / fade / shake / spin). The renderer and the stage
				     already animate `overlay.fx`; mobile simply had no way to pick
				     one, so every caption it made was static. -->
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Motion
					</p>
					<div class="flex flex-wrap gap-1.5" role="group" aria-label="Caption motion">
						{#each MEME_FX_OPTIONS as option (option.id)}
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, { fx: option.id })}
								aria-pressed={(editing.fx ?? 'none') === option.id}
								title={option.hint}
								class="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11.5px] font-bold transition active:scale-95 {(editing.fx ??
									'none') === option.id
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								<Icon name={option.icon} class="size-3.5" />
								{option.label}
							</button>
						{/each}
					</div>
				</div>

				<!-- Strength knobs (export parity): the outline width and bar
				     opacity used to be hard-coded, so the preview could never
				     match a heavier or lighter lockup. -->
				{#if editing.stroke || editing.bar}
					<div class="flex flex-col gap-2 rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
						{#if editing.stroke}
							<label class="flex items-center gap-2">
								<span class="w-16 shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
									Outline
								</span>
								<input
									type="range"
									min="0"
									max="0.2"
									step="0.01"
									value={editing.strokeWidth ?? DEFAULT_STROKE_WIDTH}
									oninput={(e) =>
										patchOverlay(editing.id, {
											strokeWidth: Number(e.currentTarget.value)
										})}
									aria-label="Outline width"
									aria-valuetext={`${Math.round((editing.strokeWidth ?? DEFAULT_STROKE_WIDTH) * 500)}%`}
									class="min-w-0 flex-1 accent-warm-500"
								/>
								<span
									class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
								>
									{Math.round((editing.strokeWidth ?? DEFAULT_STROKE_WIDTH) * 500)}%
								</span>
							</label>
						{/if}
						<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Outline colour">
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, { strokeColor: undefined })}
								aria-pressed={!editing.strokeColor}
								class="rounded-full px-2 py-0.5 text-[10px] font-bold transition {!editing.strokeColor
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								Auto
							</button>
							{#each MEME_COLORS as color (color)}
								<button
									type="button"
									onclick={() => patchOverlay(editing.id, { strokeColor: color })}
									aria-pressed={editing.strokeColor === color}
									aria-label={`Outline colour ${color}`}
									class="size-5 rounded-full border border-black/20 transition active:scale-90 {editing.strokeColor ===
									color
										? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
										: ''}"
									style={`background:${color}`}
								></button>
							{/each}
						</div>
						{#if editing.bar}
							<label class="flex items-center gap-2">
								<span class="w-16 shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
									Bar
								</span>
								<input
									type="range"
									min="0.1"
									max="1"
									step="0.05"
									value={editing.barOpacity ?? DEFAULT_BAR_OPACITY}
									oninput={(e) =>
										patchOverlay(editing.id, { barOpacity: Number(e.currentTarget.value) })}
									aria-label="Bar opacity"
									aria-valuetext={`${Math.round((editing.barOpacity ?? DEFAULT_BAR_OPACITY) * 100)}%`}
									class="min-w-0 flex-1 accent-warm-500"
								/>
								<span
									class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
								>
									{Math.round((editing.barOpacity ?? DEFAULT_BAR_OPACITY) * 100)}%
								</span>
							</label>
							<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Bar colour">
								<button
									type="button"
									onclick={() => patchOverlay(editing.id, { barColor: undefined })}
									aria-pressed={!editing.barColor}
									class="rounded-full px-2 py-0.5 text-[10px] font-bold transition {!editing.barColor
										? 'bg-[var(--brand-fill)] text-white'
										: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
								>
									Auto
								</button>
								{#each MEME_COLORS as color (color)}
									<button
										type="button"
										onclick={() => patchOverlay(editing.id, { barColor: color })}
										aria-pressed={editing.barColor === color}
										aria-label={`Bar colour ${color}`}
										class="size-5 rounded-full border border-black/20 transition active:scale-90 {editing.barColor ===
										color
											? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
											: ''}"
										style={`background:${color}`}
									></button>
								{/each}
							</div>
							<div class="flex gap-1" role="group" aria-label="Bar width">
								{#each [{ id: false, label: 'Hug text' }, { id: true, label: 'Full width' }] as option (option.label)}
									<button
										type="button"
										onclick={() => patchOverlay(editing.id, { barFull: option.id })}
										aria-pressed={!!editing.barFull === option.id}
										class="flex-1 rounded-full py-1.5 text-[11px] font-bold transition {!!editing.barFull ===
										option.id
											? 'bg-[var(--brand-fill)] text-white'
											: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
									>
										{option.label}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				<!-- Timing window (desktop caption-list parity): show this caption
				     only inside From–Until on the media clock — the export paints it
				     with the same window. -->
				{#if (mediaKind === 'video' || !!gif) && duration > 0}
					<div class="rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
						<p
							class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
						>
							Visible window
						</p>
						<label class="flex flex-col gap-1.5">
							<span class="font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums">
								From · {((editing.startMs ?? 0) / 1000).toFixed(1)}s
							</span>
							<input
								type="range"
								min="0"
								max={Math.max(0.1, duration).toFixed(1)}
								step="0.1"
								value={((editing.startMs ?? 0) / 1000).toFixed(1)}
								oninput={(e) =>
									patchOverlay(editing.id, {
										startMs: Math.round(Number(e.currentTarget.value) * 1000)
									})}
								class="accent-warm-500"
							/>
						</label>
						<label class="flex flex-col gap-1.5">
							<span class="font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums">
								Until · {((editing.endMs ?? duration * 1000) / 1000).toFixed(1)}s
							</span>
							<input
								type="range"
								min="0"
								max={Math.max(0.1, duration).toFixed(1)}
								step="0.1"
								value={((editing.endMs ?? duration * 1000) / 1000).toFixed(1)}
								oninput={(e) =>
									patchOverlay(editing.id, {
										endMs: Math.round(Number(e.currentTarget.value) * 1000)
									})}
								class="accent-warm-500"
							/>
						</label>
						{#if editing.startMs !== undefined || editing.endMs !== undefined}
							<button
								type="button"
								onclick={() => patchOverlay(editing.id, { startMs: undefined, endMs: undefined })}
								class="mt-0.5 rounded-full bg-[var(--ui-bg-accented)] py-2 text-[11.5px] font-bold text-[var(--ui-text)] transition active:scale-95"
							>
								<Icon name="i-lucide-rotate-ccw" class="mr-1 inline size-3.5" />Always visible
							</button>
						{/if}
					</div>
				{/if}
				<!-- Look clipboard (desktop ⌥⌘C/⌥⌘V parity) + "make them all match".
				     Only appearance travels; each caption keeps its text, place and
				     window. -->
				<div class="mt-1 flex gap-2">
					<button
						type="button"
						onclick={() => {
							captionStyleClipboard = captionStyleOf(editing);
							toasts.info('Caption look copied');
						}}
						class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
					>
						Copy look
					</button>
					<button
						type="button"
						onclick={() => {
							if (!captionStyleClipboard) return;
							patchOverlay(editing.id, ensureKaraokeWindow(editing, { ...captionStyleClipboard }));
						}}
						disabled={!captionStyleClipboard}
						class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] disabled:opacity-40"
					>
						Paste look
					</button>
					<button
						type="button"
						onclick={() => {
							const next = applyStyleToAll(overlays, editing.id);
							if (next === overlays) return;
							overlays = next;
							toasts.success('Look applied to every caption');
						}}
						disabled={overlays.length < 2}
						aria-label="Apply this look to all captions"
						class="flex-1 rounded-full bg-warm-500/15 py-2.5 text-[12px] font-bold text-[var(--brand-text)] transition active:scale-[0.98] disabled:opacity-40"
					>
						All captions
					</button>
				</div>
				<div class="mt-1 flex gap-2">
					<button
						type="button"
						onclick={() => duplicateOverlay(editing.id)}
						class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-3 text-[13px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
					>
						<Icon name="i-lucide-copy" class="mr-1 inline size-4" />Duplicate
					</button>
					<button
						type="button"
						onclick={() => {
							removeOverlay(editing.id);
							closeSheet();
						}}
						class="flex-1 rounded-full bg-[var(--tone-error-bg,rgba(239,68,68,0.16))] py-3 text-[13px] font-bold text-[var(--tone-error-text,#ef4444)] transition active:scale-[0.98]"
					>
						Delete
					</button>
					<button
						type="button"
						onclick={closeSheet}
						class="flex-1 rounded-full bg-[var(--brand-fill)] py-3 text-[13px] font-bold text-white transition active:scale-[0.98]"
					>
						Done
					</button>
				</div>
			</div>
		{/if}
	</StudioSheet>

	<!-- Sticker layer style sheet (`?layer=<id>` — second tap on a selected
	     sticker): rotate/flip/opacity + timing windows on video — every field
	     the export burns (`paintImageOverlays`), desktop inspector parity. -->
	<StudioSheet
		open={!!layerEditing}
		title="Edit sticker"
		icon="i-lucide-sticker"
		onclose={closeSheet}
	>
		{#if layerEditing}
			{@const id = layerEditing.id}
			<div class="flex flex-col gap-4">
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Rotate
					</p>
					<div class="flex gap-2">
						<button
							type="button"
							onclick={() =>
								patchLayer(id, { rotate: ((layerEditing.rotate ?? 0) - 90 + 360) % 360 })}
							class="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
						>
							<Icon name="i-lucide-rotate-ccw" class="size-4" />−90°
						</button>
						<button
							type="button"
							onclick={() => patchLayer(id, { rotate: ((layerEditing.rotate ?? 0) + 90) % 360 })}
							class="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
						>
							<Icon name="i-lucide-rotate-cw" class="size-4" />+90°
						</button>
						{#if layerEditing.rotate}
							<button
								type="button"
								onclick={() => patchLayer(id, { rotate: 0 })}
								class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
							>
								Reset
							</button>
						{/if}
					</div>
				</div>

				<div class="flex gap-2">
					<button
						type="button"
						onclick={() => patchLayer(id, { flipH: !layerEditing.flipH })}
						aria-pressed={layerEditing.flipH ?? false}
						class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-[12px] font-bold transition {layerEditing.flipH
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						<Icon name="i-lucide-flip-horizontal" class="size-4" />Flip H
					</button>
					<button
						type="button"
						onclick={() => patchLayer(id, { flipV: !layerEditing.flipV })}
						aria-pressed={layerEditing.flipV ?? false}
						class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-[12px] font-bold transition {layerEditing.flipV
							? 'bg-[var(--brand-fill)] text-white'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
					>
						<Icon name="i-lucide-flip-vertical" class="size-4" />Flip V
					</button>
				</div>

				<label class="flex flex-col gap-1.5">
					<span class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						Size · {Math.round(layerEditing.size * 100)}% of frame
					</span>
					<input
						type="range"
						min="0.05"
						max="0.9"
						step="0.01"
						value={layerEditing.size}
						oninput={(e) => patchLayer(id, { size: Number(e.currentTarget.value) })}
						class="accent-warm-500"
					/>
					<span class="text-[10px] text-[var(--ui-text-muted)]"
						>Or pinch the sticker on the canvas.</span
					>
				</label>

				<label class="flex flex-col gap-1.5">
					<span class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						Opacity · {Math.round((layerEditing.opacity ?? 1) * 100)}%
					</span>
					<input
						type="range"
						min="0.05"
						max="1"
						step="0.05"
						value={layerEditing.opacity ?? 1}
						oninput={(e) => patchLayer(id, { opacity: Number(e.currentTarget.value) })}
						class="accent-warm-500"
					/>
				</label>

				<!-- Background cut-out (desktop parity): flood-fills the
				     border-connected color away; stored as a hint on the layer. -->
				{#if !layerAssets.isAnimatedSource(layerEditing.src)}
					<div class="rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
						<div class="flex items-center gap-2">
							<Icon name="i-lucide-wand-2" class="size-4 shrink-0 text-[var(--brand-text)]" />
							<span
								class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
							>
								Background
							</span>
							<button
								type="button"
								onclick={() => {
									if (layerEditing.bg) {
										patchLayer(id, { bg: undefined });
										return;
									}
									void enableLayerCutout(layerEditing);
								}}
								aria-pressed={!!layerEditing.bg}
								class="ml-auto rounded-full px-2.5 py-1 text-[10.5px] font-bold transition {layerEditing.bg
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								{layerEditing.bg ? 'Removed' : 'Remove'}
							</button>
							{#if layerEditing.bg}
								<input
									type="color"
									value={layerEditing.bg.color}
									oninput={(event) =>
										patchLayer(id, {
											bg: { ...layerEditing.bg!, color: event.currentTarget.value }
										})}
									aria-label="Background color"
									class="size-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
								/>
							{/if}
						</div>
						{#if layerEditing.bg}
							<label class="mt-2 flex flex-col gap-1">
								<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)] uppercase">
									Tolerance · {layerEditing.bg.tolerance}
								</span>
								<input
									type="range"
									min="0"
									max="80"
									step="1"
									value={layerEditing.bg.tolerance}
									oninput={(event) =>
										patchLayer(id, {
											bg: {
												...layerEditing.bg!,
												tolerance: Math.round(Number(event.currentTarget.value))
											}
										})}
									class="accent-warm-500"
								/>
							</label>
						{/if}
						<!-- Eraser brush: rub out what the color fill missed. -->
						<div class="mt-2 flex items-center gap-2">
							<button
								type="button"
								onclick={() => (erasingLayerId === id ? stopLayerErase() : startLayerErase(id))}
								aria-pressed={erasingLayerId === id}
								class="rounded-full px-2.5 py-1 text-[10.5px] font-bold transition {erasingLayerId ===
								id
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								{erasingLayerId === id ? 'Erasing…' : 'Erase edges'}
							</button>
							{#if layerEditing.erase?.length}
								<span class="ml-auto text-[10px] text-[var(--ui-text-muted)]">
									{layerEditing.erase.length} stroke{layerEditing.erase.length === 1 ? '' : 's'}
								</span>
							{/if}
						</div>
						{#if erasingLayerId === id}
							<label class="mt-2 flex flex-col gap-1">
								<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)] uppercase">
									Brush · {eraseBrushPct}%
								</span>
								<input
									type="range"
									min="1"
									max="30"
									step="1"
									bind:value={eraseBrushPct}
									class="accent-warm-500"
								/>
							</label>
							<div class="mt-2 flex items-center gap-2">
								<button
									type="button"
									disabled={!layerEditing.erase?.length}
									onclick={() => undoLayerErase(id)}
									class="rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] disabled:opacity-30"
								>
									Undo
								</button>
								<button
									type="button"
									disabled={!layerEditing.erase?.length}
									onclick={() => patchLayer(id, { erase: undefined })}
									class="rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] disabled:opacity-30"
								>
									Clear
								</button>
								<button
									type="button"
									onclick={stopLayerErase}
									class="ml-auto rounded-full bg-[var(--brand-fill)] px-2.5 py-1 text-[10.5px] font-bold text-white"
								>
									Done
								</button>
							</div>
						{/if}
					</div>
				{/if}

				{#if mediaKind === 'video' && duration > 0}
					<div class="rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
						<p
							class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
						>
							Visible window (video)
						</p>
						<label class="flex flex-col gap-1.5">
							<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)] uppercase">
								From · {((layerEditing.startMs ?? 0) / 1000).toFixed(1)}s
							</span>
							<input
								type="range"
								min="0"
								max={duration}
								step="0.1"
								value={(layerEditing.startMs ?? 0) / 1000}
								oninput={(e) => {
									const v = Number(e.currentTarget.value);
									patchLayer(id, {
										startMs: v > 0 ? Math.round(v * 1000) : undefined,
										endMs: layerEditing.endMs
									});
								}}
								class="accent-warm-500"
							/>
						</label>
						<label class="mt-1.5 flex flex-col gap-1.5">
							<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)] uppercase">
								Until · {((layerEditing.endMs ?? duration * 1000) / 1000).toFixed(1)}s
							</span>
							<input
								type="range"
								min="0"
								max={duration}
								step="0.1"
								value={(layerEditing.endMs ?? duration * 1000) / 1000}
								oninput={(e) => {
									const v = Number(e.currentTarget.value);
									patchLayer(id, {
										startMs: layerEditing.startMs,
										endMs: v < duration ? Math.round(v * 1000) : undefined
									});
								}}
								class="accent-warm-500"
							/>
						</label>
						{#if layerEditing.startMs !== undefined || layerEditing.endMs !== undefined}
							<button
								type="button"
								onclick={() => patchLayer(id, { startMs: undefined, endMs: undefined })}
								class="mt-1.5 w-full rounded-full bg-[var(--ui-bg-accented)] py-2 text-[12px] font-bold text-[var(--ui-text)]"
							>
								Always visible
							</button>
						{/if}
					</div>
				{/if}

				<div class="mt-1 flex gap-2">
					<button
						type="button"
						onclick={() => duplicateLayer(id)}
						class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-3 text-[13px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
					>
						<Icon name="i-lucide-copy" class="mr-1 inline size-4" />Duplicate
					</button>
					<button
						type="button"
						onclick={() => {
							removeLayer(id);
							closeSheet();
						}}
						class="flex-1 rounded-full bg-[var(--tone-error-bg,rgba(239,68,68,0.16))] py-3 text-[13px] font-bold text-[var(--tone-error-text,#ef4444)] transition active:scale-[0.98]"
					>
						Delete
					</button>
					<button
						type="button"
						onclick={closeSheet}
						class="flex-1 rounded-full bg-[var(--brand-fill)] py-3 text-[13px] font-bold text-white transition active:scale-[0.98]"
					>
						Done
					</button>
				</div>
			</div>
		{/if}
	</StudioSheet>

	<!-- Trim & speed sheet (video; persisted as MemeSlot trim fields). -->
	<StudioSheet
		open={panel === 'trim'}
		title="Trim & speed"
		icon="i-lucide-scissors"
		onclose={closeSheet}
	>
		{#if duration > 0}
			<div class="flex flex-col gap-4">
				<p
					class="text-center font-mono text-[13px] text-[var(--brand-text)] tabular-nums"
					title="In / out timecode at {exportSettings.fps}fps"
				>
					{formatTimecode(trimStart, exportSettings.fps)} —
					{formatTimecode(trimEnd ?? duration, exportSettings.fps)} ·
					{((trimEnd ?? duration) - trimStart).toFixed(1)}s
				</p>
				{#if mediaKind === 'video'}
					<!-- Expert clips: the edit list that actually exports. The sliders
					     hide while it's active — the list owns the window. -->
					<div class="rounded-xl border border-violet-500/25 bg-violet-500/5 p-2.5">
						<div class="flex items-center justify-between gap-2">
							<p class="text-[10px] font-bold tracking-wider text-violet-600 uppercase">
								{clipMode ? `Clips · ${clips.length}` : 'Clips'}
							</p>
							{#if clipMode}
								<span class="font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums">
									{clipsExportDurationSec(clips, speedWindows, playbackRate).toFixed(1)}s export
								</span>
							{/if}
						</div>
						{#if clipMode}
							<div class="mt-1.5 flex flex-wrap gap-1">
								{#each clips as clip, index (clip.id)}
									<button
										type="button"
										onclick={() => selectClip(clip)}
										class="rounded-md border px-2 py-1 text-left text-[10px] font-bold transition {selectedClipId ===
										clip.id
											? 'border-violet-500 bg-violet-500 text-[var(--ui-text)]'
											: 'border-violet-500/25 bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)]'}"
									>
										{index + 1} · {clip.startSec.toFixed(1)}–{clip.endSec.toFixed(1)}s
										{#if clipFreezeSec(clip) > 0}
											<span class="ml-1 opacity-80">❄{clipFreezeSec(clip)}s</span>
										{/if}
										{#if clipDipSec(clip) > 0}
											<span class="ml-1 opacity-80">◐{clipDipSec(clip)}s</span>
										{/if}
										{#if clipDissolveSec(clip) > 0}
											<span class="ml-1 opacity-80">⇄{clipDissolveSec(clip)}s</span>
										{/if}
									</button>
								{/each}
							</div>
							<div class="mt-2 grid grid-cols-2 gap-1.5">
								<button
									type="button"
									onclick={splitClipHere}
									class="rounded-lg bg-violet-500/15 py-2 text-[11px] font-bold text-violet-600"
								>
									Split at playhead
								</button>
								<button
									type="button"
									onclick={deleteSelectedClip}
									disabled={clips.length <= 1}
									class="rounded-lg bg-red-500/10 py-2 text-[11px] font-bold text-red-500 disabled:opacity-40"
								>
									Delete clip
								</button>
								<button
									type="button"
									onclick={() => moveSelectedClip(-1)}
									class="rounded-lg bg-[var(--ui-bg-accented)] py-2 text-[11px] font-bold text-[var(--ui-text)]"
								>
									Earlier
								</button>
								<button
									type="button"
									onclick={() => moveSelectedClip(1)}
									class="rounded-lg bg-[var(--ui-bg-accented)] py-2 text-[11px] font-bold text-[var(--ui-text)]"
								>
									Later
								</button>
							</div>
							<!-- Freeze frame: hold the SELECTED clip's last frame. It is
							     export-only time, so the export length above includes it.
							     Playback here runs on the source clock, which has no second
							     for the hold — the chip on the clip is the marker. -->
							{#if selectedClip}
								<div class="mt-2 flex items-center gap-1">
									<span
										class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
									>
										<Icon name="i-lucide-snowflake" class="size-3" /> Freeze
									</span>
									{#each [0, 0.5, 1, 2, 3] as step (step)}
										<button
											type="button"
											onclick={() => setClipFreeze(step)}
											aria-pressed={clipFreezeSec(selectedClip) === step}
											aria-label={step === 0 ? 'No freeze' : `Freeze ${step} seconds`}
											class="flex-1 rounded-lg py-1.5 text-[10.5px] font-bold transition active:scale-95 {clipFreezeSec(
												selectedClip
											) === step
												? 'bg-violet-500 text-[var(--ui-text)]'
												: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
										>
											{step === 0 ? 'Off' : `${step}s`}
										</button>
									{/each}
								</div>
								<!-- Transition into this clip: overlaps the picture, so the
								     export length above never changes. -->
								{#if selectedClipIsFirst}
									<p class="mt-1.5 text-[10px] leading-snug text-[var(--ui-text-muted)]">
										This is the first clip — dips and dissolves need a clip before it.
									</p>
								{:else}
									<div class="mt-1.5 flex items-center gap-1">
										<span
											class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
										>
											<Icon name="i-lucide-circle-dot" class="size-3" /> Dip
										</span>
										{#each [0, 0.3, 0.5, 1] as step (step)}
											<button
												type="button"
												onclick={() =>
													setClipDip(step, selectedClip?.dipTo === 'white' ? 'white' : 'black')}
												aria-pressed={clipDipSec(selectedClip) === step}
												aria-label={step === 0 ? 'No dip' : `Dip ${step} seconds`}
												class="flex-1 rounded-lg py-1.5 text-[10.5px] font-bold transition active:scale-95 {clipDipSec(
													selectedClip
												) === step
													? 'bg-violet-500 text-[var(--ui-text)]'
													: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
											>
												{step === 0 ? 'Off' : `${step}s`}
											</button>
										{/each}
										<button
											type="button"
											onclick={() =>
												setClipDip(
													clipDipSec(selectedClip) || 0.5,
													selectedClip?.dipTo === 'white' ? 'black' : 'white'
												)}
											aria-pressed={selectedClip?.dipTo === 'white'}
											aria-label="Dip to white"
											class="rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition active:scale-95 {selectedClip?.dipTo ===
											'white'
												? 'bg-white text-black'
												: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
										>
											W
										</button>
									</div>
									<div class="mt-1.5 flex items-center gap-1">
										<span
											class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
										>
											<Icon name="i-lucide-shuffle" class="size-3" /> Dissolve
										</span>
										{#each [0, 0.3, 0.5, 1] as step (step)}
											<button
												type="button"
												onclick={() => setClipDissolve(step)}
												aria-pressed={clipDissolveSec(selectedClip) === step}
												aria-label={step === 0 ? 'No dissolve' : `Dissolve ${step} seconds`}
												class="flex-1 rounded-lg py-1.5 text-[10.5px] font-bold transition active:scale-95 {clipDissolveSec(
													selectedClip
												) === step
													? 'bg-violet-500 text-[var(--ui-text)]'
													: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
											>
												{step === 0 ? 'Off' : `${step}s`}
											</button>
										{/each}
									</div>
								{/if}
							{/if}
							<button
								type="button"
								onclick={exitClips}
								class="mt-1.5 w-full rounded-full bg-[var(--ui-bg-accented)] py-1.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
							>
								Back to one window
							</button>
						{:else}
							<p class="mt-1 text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
								Split the video into windows you can delete or reorder — the export plays them in
								this order.
							</p>
							<button
								type="button"
								onclick={enableClips}
								class="mt-1.5 w-full rounded-lg bg-violet-500/15 py-2 text-[11px] font-bold text-violet-600"
							>
								Split into clips
							</button>
						{/if}
					</div>
				{/if}
				{#if !clipMode}
					<!-- Precision trim: sliders step by one FRAME (not 0.1s) and each
					     edge can be parked at the playhead — the NLE grammar, which
					     beats dragging a slider with a finger. The button sits OUTSIDE
					     the label: nested in it, its accessible name collapsed to the
					     label text ("Start") and a tap could drag the slider instead. -->
					<div class="flex flex-col gap-1.5">
						<div class="flex items-center justify-between gap-2">
							<label
								for="trim-in"
								class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
								>Start · {formatTimecode(trimStart, exportSettings.fps)}</label
							>
							<button
								type="button"
								onclick={() => setTrimEdge('start')}
								aria-label="Set the in point at the playhead"
								title="Set the in point to the playhead (frame-accurate)"
								class="rounded-full bg-[var(--ui-bg-accented)] px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition active:scale-95"
							>
								Set at playhead
							</button>
						</div>
						<input
							id="trim-in"
							type="range"
							min="0"
							max={Math.max(0, (trimEnd ?? duration) - 0.5)}
							step={frameStepSec}
							value={trimStart}
							aria-valuetext={formatTimecode(trimStart, exportSettings.fps)}
							oninput={(e) => {
								const v = Number(e.currentTarget.value);
								trimStart = Math.min(v, (trimEnd ?? duration) - 0.5);
								if (videoEl) videoEl.currentTime = trimStart;
							}}
							onpointerdown={beginGesture}
							onchange={endGesture}
							class="accent-warm-500"
						/>
					</div>
					<div class="flex flex-col gap-1.5">
						<div class="flex items-center justify-between gap-2">
							<label
								for="trim-out"
								class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
								>End · {formatTimecode(trimEnd ?? duration, exportSettings.fps)}</label
							>
							<button
								type="button"
								onclick={() => setTrimEdge('end')}
								aria-label="Set the out point at the playhead"
								title="Set the out point to the playhead (frame-accurate)"
								class="rounded-full bg-[var(--ui-bg-accented)] px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition active:scale-95"
							>
								Set at playhead
							</button>
						</div>
						<input
							id="trim-out"
							type="range"
							min={Math.min(duration, trimStart + 0.5)}
							max={duration}
							step={frameStepSec}
							value={trimEnd ?? duration}
							aria-valuetext={formatTimecode(trimEnd ?? duration, exportSettings.fps)}
							oninput={(e) => (trimEnd = Math.max(Number(e.currentTarget.value), trimStart + 0.5))}
							onpointerdown={beginGesture}
							onchange={endGesture}
							class="accent-warm-500"
						/>
					</div>
					<div class="flex items-center justify-center gap-2">
						<button
							type="button"
							onclick={() => stepPlayheadFrames(-1)}
							aria-label="Step back one frame"
							class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-3 py-1.5 text-[11px] font-bold text-[var(--ui-text)] transition active:scale-95"
						>
							<Icon name="i-lucide-step-back" class="size-3.5" />
							<span class="font-mono tabular-nums">1f</span>
						</button>
						<span class="font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums">
							{formatTimecode(currentTime, exportSettings.fps)}
						</span>
						<button
							type="button"
							onclick={() => stepPlayheadFrames(1)}
							aria-label="Step forward one frame"
							class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-3 py-1.5 text-[11px] font-bold text-[var(--ui-text)] transition active:scale-95"
						>
							<span class="font-mono tabular-nums">1f</span>
							<Icon name="i-lucide-step-forward" class="size-3.5" />
						</button>
					</div>
				{/if}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Speed
					</p>
					<div class="flex gap-2">
						{#each [0.5, 0.75, 1, 1.25, 1.5, 2] as rate (rate)}
							<button
								type="button"
								onclick={() => {
									if (playbackRate === rate) return;
									snapshot();
									playbackRate = rate;
								}}
								class="flex-1 rounded-lg py-2 text-[12px] font-bold transition {playbackRate ===
								rate
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)]'}"
							>
								{rate}×
							</button>
						{/each}
					</div>
				</div>
				<button
					type="button"
					onclick={() => {
						if (clipMode) {
							toasts.info('Leave the clip sequence to reset the window');
							return;
						}
						if (trimStart === 0 && trimEnd === null && playbackRate === 1) return;
						snapshot();
						trimStart = 0;
						trimEnd = null;
						playbackRate = 1;
					}}
					class="w-full rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[13px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] {clipMode
						? 'opacity-40'
						: ''}"
				>
					Reset window
				</button>
			</div>
		{:else}
			<p class="py-6 text-center text-[13px] text-[var(--ui-text-muted)]">
				Add a video to trim it.
			</p>
		{/if}
	</StudioSheet>

	<!-- Looks sheet (CSS filter presets shared with the desktop studio). -->
	<StudioSheet open={panel === 'look'} title="Looks" icon="i-lucide-droplet" onclose={closeSheet}>
		<div class="grid grid-cols-4 gap-2.5">
			{#each MEME_LOOKS as look (look.id)}
				<button
					type="button"
					onclick={() => {
						if (lookId === look.id) return;
						snapshot();
						lookId = look.id as MemeLookId;
						// A fresh grade starts at full strength — the slider then
						// dials THIS look (the previous look's strength is not a
						// meaningful default for a different chain).
						lookIntensity = 1;
					}}
					class="rounded-xl p-1 text-center transition active:scale-95 {lookId === look.id
						? 'ring-2 ring-warm-500'
						: ''}"
				>
					<span
						class="block h-16 rounded-lg"
						style="background:linear-gradient(135deg,#f472b6,#fbbf24,#22d3ee);filter:{memeLookCss(
							look.id
						)}"
					></span>
					<span class="mt-1 block text-[10.5px] font-bold text-[var(--ui-text)]">{look.label}</span>
				</button>
			{/each}
		</div>
		<!-- Strength: the same scaled chain the export burns (0% = no grade). -->
		{#if lookId !== 'none'}
			<label class="mt-3 flex items-center gap-2">
				<span class="w-14 shrink-0 text-[11px] font-bold text-[var(--ui-text-muted)] uppercase">
					Strength
				</span>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					value={lookIntensity}
					oninput={(e) => {
						const value = Number(e.currentTarget.value);
						if (value === lookIntensity) return;
						lookIntensity = value;
					}}
					onpointerdown={beginGesture}
					onchange={endGesture}
					aria-label="Look strength"
					aria-valuetext={`${Math.round(lookIntensity * 100)}%`}
					class="min-w-0 flex-1 accent-warm-500"
				/>
				<span
					class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
				>
					{Math.round(lookIntensity * 100)}%
				</span>
			</label>
		{/if}
		<p class="mt-3 text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
			Looks preview live and burn into the export exactly as shown — the same presets as the desktop
			studio.
		</p>

		<!-- Manual correction: applies with or without a preset, after it. -->
		<div class="mt-3 rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
			<div class="mb-1 flex items-center justify-between">
				<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Adjust
				</p>
				{#if !isNeutralAdjust(adjust)}
					<button
						type="button"
						onclick={() => {
							snapshot();
							adjust = { ...DEFAULT_ADJUST };
							musicSoundId = null;
							musicGain = DEFAULT_BED_GAIN;
							musicLoop = true;
						}}
						class="rounded-full bg-[var(--ui-bg-accented)] px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition active:scale-95"
					>
						Reset
					</button>
				{/if}
			</div>
			{#each ADJUST_DIALS as dial (dial.key)}
				<label class="flex items-center gap-2 py-0.5">
					<span class="w-16 shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
						{dial.label}
					</span>
					<input
						type="range"
						min={ADJUST_RANGE[dial.key].min}
						max={ADJUST_RANGE[dial.key].max}
						step={ADJUST_RANGE[dial.key].step}
						value={adjust[dial.key]}
						oninput={(e) => (adjust = { ...adjust, [dial.key]: Number(e.currentTarget.value) })}
						onpointerdown={beginGesture}
						onchange={endGesture}
						aria-label={dial.label}
						aria-valuetext={`${Math.round(adjust[dial.key] * 100)}%`}
						class="min-w-0 flex-1 accent-warm-500"
					/>
					<span
						class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
					>
						{Math.round(adjust[dial.key] * 100)}%
					</span>
				</label>
			{/each}
		</div>
	</StudioSheet>

	<!-- Soundboard sheet (Phase 4 — the Audio quick tool). -->
	<StudioSheet open={panel === 'audio'} title="Sounds" icon="i-lucide-music" onclose={closeSheet}>
		<div class="flex flex-col gap-4">
			<button
				type="button"
				onclick={() => soundIO.stopPreview()}
				class="self-start rounded-full border border-[var(--ui-border-muted)] px-3 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition hover:border-warm-500/60 hover:text-[var(--brand-text)]"
			>
				<Icon name="i-lucide-square" class="mr-1 inline size-3" /> Stop sound preview
			</button>
			<!-- Staged cues -->
			{#if sfxCues.length}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Cue sheet · {sfxCues.length}/{MAX_SFX_CUES}
					</p>
					<div class="flex flex-col gap-1.5">
						{#each sfxCues as cue (cue.id)}
							{@const isCueSelected = selectedCueId === cue.id}
							<div
								class="rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-1.5 transition {isCueSelected
									? 'ring-1 ring-warm-500/50'
									: ''}"
							>
								<div class="flex items-center gap-2">
									<button
										type="button"
										onclick={() => previewCueSound(cue)}
										aria-label="Preview {cueLabel(cue)}"
										class="grid size-7 shrink-0 place-items-center rounded-full bg-primary-500/15 text-primary-500"
									>
										<Icon name="i-lucide-play" class="size-3.5" />
									</button>
									<button
										type="button"
										onclick={() => (selectedCueId = isCueSelected ? null : cue.id)}
										aria-pressed={isCueSelected}
										title="Select to trim in/out"
										class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
									>
										<span class="min-w-0 truncate text-[12px] font-bold">{cueLabel(cue)}</span>
										{#if cue.offsetMs || cue.durationMs}
											{@const inPoint = (cue.offsetMs ?? 0) / 1000}
											{@const outPoint = cue.durationMs
												? inPoint + cue.durationMs / 1000
												: cueNaturalSec(cue)}
											<span
												class="shrink-0 rounded-full bg-warm-500/15 px-1 font-mono text-[9px] font-bold text-[var(--ui-text)]"
											>
												{inPoint.toFixed(1)}–{outPoint.toFixed(1)}s
											</span>
										{/if}
									</button>
									<span
										class="shrink-0 font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums"
									>
										{fmtTime(cue.atMs / 1000)}
									</span>
									<button
										type="button"
										onclick={() => removeSfxCue(cue.id)}
										aria-label="Remove cue"
										class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
									>
										<Icon name="i-lucide-x" class="size-3.5" />
									</button>
								</div>
								{#if isCueSelected}
									<div class="mt-1.5">
										<CueTrimWaveform
											{cue}
											naturalSec={cueNaturalSec(cue)}
											tone="dark"
											onTrim={(trim) => setCueTrim(cue.id, trim)}
										/>
									</div>
									<!-- Level: the export mix multiplies the sound by this
									     value, and the audition now matches it. -->
									<label class="mt-2 flex items-center gap-2">
										<Icon
											name="i-lucide-volume-2"
											class="size-3.5 shrink-0 text-[var(--ui-text-muted)]"
										/>
										<input
											type="range"
											min="0"
											max="1"
											step="0.05"
											value={cue.gain ?? 1}
											oninput={(e) => setCueGain(cue.id, Number(e.currentTarget.value))}
											onpointerdown={beginGesture}
											onchange={endGesture}
											aria-label="Volume for {cueLabel(cue)}"
											class="min-w-0 flex-1 accent-warm-500"
										/>
										<span
											class="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
										>
											{Math.round((cue.gain ?? 1) * 100)}%
										</span>
									</label>
								{/if}
							</div>
						{/each}
					</div>
					<p class="mt-1 text-[10.5px] text-[var(--ui-text-muted)]">
						{#if mediaKind === 'video'}
							Sounds fire at their cue point and burn into the published video.
						{:else}
							An image with sounds publishes as a short video.
						{/if}
					</p>
				</div>
			{/if}

			<!-- Saved library sounds (shared store — the /more/sounds page writes
			     here): tap = audition + stage a custom cue, mixed into exports
			     through the same library decoder the desktop uses. -->
			{#if soundLibrary.list.length && (!soundMatches || soundMatches.library.length)}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Your sounds · {soundLibrary.list.length}
					</p>
					<div class="flex flex-col gap-1.5">
						{#each soundMatches ? soundMatches.library : soundLibrary.list as sound (sound.id)}
							<button
								type="button"
								onclick={() => {
									previewSound(sound);
									addCustomCue(sound);
								}}
								class="flex items-center gap-2 rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-1.5 text-left transition active:scale-[0.98]"
							>
								<span
									class="grid size-7 shrink-0 place-items-center rounded-full bg-warm-500/15 text-[var(--ui-text)]"
									aria-hidden="true"
								>
									<Icon name="i-lucide-audio-lines" class="size-3.5" />
								</span>
								<span class="min-w-0 flex-1 truncate text-[12px] font-bold">{sound.label}</span>
								<span
									class="shrink-0 font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums"
								>
									{sound.durationSec.toFixed(1)}s
								</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Voiceover: the desktop sound dialog has had a mic since V1, mobile
			     had no recording path at all. Records through the shared store, so
			     the take lands in "Your sounds" and one tap stages it as a cue. -->
			{#if soundIO.micSupported}
				<div
					class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-2.5"
				>
					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={() => void soundIO.toggleMic('Voiceover')}
							aria-pressed={soundIO.recording}
							class="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[12px] font-bold transition active:scale-[0.98] {soundIO.recording
								? 'bg-red-500/90 text-white'
								: 'bg-[var(--brand-fill)] text-white'}"
						>
							<Icon
								name={soundIO.recording ? 'i-lucide-square' : 'i-lucide-mic'}
								class="size-3.5"
							/>
							{soundIO.recording ? 'Stop recording' : 'Record voiceover'}
						</button>
						{#if soundIO.recording}
							<span
								class="shrink-0 font-mono text-[11px] font-bold text-[var(--ui-text)] tabular-nums"
								aria-live="polite"
							>
								{soundIO.recordingElapsedSec.toFixed(1)}s
							</span>
							<button
								type="button"
								onclick={() => soundIO.pauseResumeMic()}
								aria-label={soundIO.recordingPaused ? 'Resume recording' : 'Pause recording'}
								class="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--ui-bg-accented)] text-[var(--ui-text)]"
							>
								<Icon
									name={soundIO.recordingPaused ? 'i-lucide-play' : 'i-lucide-pause'}
									class="size-3.5"
								/>
							</button>
						{/if}
					</div>
					<p class="mt-1.5 text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
						{#if soundIO.micDenied}
							Microphone access was blocked — allow it in the browser, or import an audio file
							below.
						{:else}
							The take lands in “Your sounds” — tap it to drop the voiceover at the playhead.
						{/if}
					</p>
				</div>
			{/if}

			<!-- Background music: one saved sound looped under everything. -->
			<MusicBedRow
				soundId={musicSoundId}
				gain={musicGain}
				loop={musicLoop}
				onChange={(patch) => {
					snapshot();
					if (patch.soundId !== undefined) musicSoundId = patch.soundId;
					if (patch.gain !== undefined) musicGain = patch.gain;
					if (patch.loop !== undefined) musicLoop = patch.loop;
				}}
			/>

			<!-- Import from device (desktop `soundIO.importFile` parity): hidden
		     input + full-width tile; the store handles size gates, duration
		     probe and toasts, then the sound appears in “Your sounds” above. -->
			<input
				type="file"
				accept="audio/*"
				class="hidden"
				bind:this={soundImportInput}
				onchange={importSoundFile}
			/>
			<button
				type="button"
				onclick={() => soundImportInput?.click()}
				class="flex items-center gap-2 rounded-lg border border-dashed border-[var(--ui-border-muted)] px-2.5 py-3 text-left transition active:scale-[0.98]"
			>
				<span
					class="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--ui-bg-accented)] text-[var(--ui-text)]"
					aria-hidden="true"
				>
					<Icon name="i-lucide-file-audio" class="size-4" />
				</span>
				<span class="min-w-0 flex-1">
					<span class="block text-[12.5px] font-bold">Import from device</span>
					<span class="block text-[10.5px] text-[var(--ui-text-muted)]"
						>MP3 / M4A / WAV up to 8 MB</span
					>
				</span>
				<Icon name="i-lucide-plus" class="size-4 shrink-0 text-[var(--ui-text-muted)]" />
			</button>

			<!-- Search: 31 synth sounds + a personal library is too much to scan
			     on a phone, so the sheet filters like the desktop picker. -->
			<label class="flex items-center gap-2 rounded-full bg-[var(--ui-bg-muted)] px-3 py-2">
				<Icon name="i-lucide-search" class="size-3.5 shrink-0 text-[var(--ui-text-muted)]" />
				<input
					type="search"
					bind:value={soundQuery}
					placeholder="Search sounds"
					aria-label="Search sounds"
					class="min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-muted)]"
				/>
				{#if soundQuery}
					<button
						type="button"
						onclick={() => (soundQuery = '')}
						aria-label="Clear sound search"
						class="grid size-5 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)]"
					>
						<Icon name="i-lucide-x" class="size-3.5" />
					</button>
				{/if}
			</label>

			{#if soundMatches && !soundMatches.buckets.length && !soundMatches.library.length}
				<p class="py-4 text-center text-[12px] text-[var(--ui-text-muted)]">
					No sounds match “{soundQuery.trim()}”.
				</p>
			{/if}

			<!-- Sound pads by vibe -->
			{#each soundMatches ? soundMatches.buckets : SFX_BUCKETS as bucket (bucket.id)}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						{bucket.label}
					</p>
					<div class="grid grid-cols-4 gap-2">
						{#each bucket.ids as sfx (sfx)}
							<button
								type="button"
								onclick={() => {
									previewSfx(sfx as MemeSfxId);
									addSfxCue(sfx as MemeSfxId, { checkpoint: true });
								}}
								class="rounded-lg bg-[var(--ui-bg-accented)] px-1 py-2.5 text-[10.5px] leading-tight font-bold text-[var(--ui-text)] transition active:scale-90"
							>
								{SFX_LABELS[sfx as MemeSfxId]}
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</StudioSheet>

	<!-- GIF library sheet (`?panel=gif`): the shared Giphy picker (inline
	     variant) — trending + search + stickers. Single pick stages through
	     the fetcher; multi-pick queues the rest for mass production. -->
	<StudioSheet open={panel === 'gif'} title="GIF library" icon="iconoven:gif" onclose={closeSheet}>
		<div class="mb-2 flex rounded-full bg-[var(--ui-bg-muted)] p-1">
			<button
				type="button"
				onclick={() => (gifPickAsLayer = false)}
				aria-pressed={!gifPickAsLayer}
				class="flex-1 rounded-full py-1.5 text-[12px] font-bold transition {!gifPickAsLayer
					? 'bg-[var(--brand-fill)] text-white'
					: 'text-[var(--ui-text-muted)]'}"
			>
				As base
			</button>
			<button
				type="button"
				onclick={() => (gifPickAsLayer = true)}
				aria-pressed={gifPickAsLayer}
				class="flex-1 rounded-full py-1.5 text-[12px] font-bold transition {gifPickAsLayer
					? 'bg-[var(--brand-fill)] text-white'
					: 'text-[var(--ui-text-muted)]'}"
			>
				As sticker
			</button>
		</div>
		<div class="h-[48vh]">
			<GifPicker
				variant="inline"
				multiple
				onpick={(gif) => (gifPickAsLayer ? addGifLayer(gif) : void pickGifForStage(gif))}
				onpickmany={(gifs) => {
					if (gifPickAsLayer) {
						for (const gif of gifs) addGifLayer(gif);
						return;
					}
					void pickGifsForStage(gifs);
				}}
			/>
		</div>
	</StudioSheet>

	<!-- FX sheet (`?panel=fx`): timed frame-FX windows (the desktop FX picker
	     model). Tap an effect to start a 600ms window at the playhead; the
	     track lists windows with per-window strength + delete. Burns into
	     every export exactly like the desktop studio. -->
	<StudioSheet open={panel === 'fx'} title="Effects" icon="i-lucide-sparkles" onclose={closeSheet}>
		<div class="flex flex-col gap-4">
			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Tap to add at the playhead ({(playheadMs() / 1000).toFixed(1)}s)
				</p>
				<div class="grid grid-cols-3 gap-2">
					{#each FRAME_FX_IDS as fx (fx)}
						<button
							type="button"
							onclick={() => addFxWindow(fx)}
							class="rounded-lg bg-[var(--ui-bg-accented)] px-1 py-2.5 text-[10.5px] leading-tight font-bold text-[var(--ui-text)] transition active:scale-90"
						>
							{FRAME_FX_LABELS[fx]}
						</button>
					{/each}
				</div>
			</div>

			{#if fxWindows.length}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						FX track · {fxWindows.length}/{MAX_FX_WINDOWS}
					</p>
					<div class="flex flex-col gap-2">
						{#each fxWindows as win, index (index)}
							<div class="rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-2">
								<div class="flex items-center gap-2">
									<span class="min-w-0 flex-1 truncate text-[12px] font-bold">
										{FRAME_FX_LABELS[win.fx]}
									</span>
									<span
										class="shrink-0 font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums"
									>
										{(win.startMs / 1000).toFixed(1)}–{(win.endMs / 1000).toFixed(1)}s
									</span>
									<button
										type="button"
										onclick={() => removeFxWindow(index)}
										aria-label="Remove {FRAME_FX_LABELS[win.fx]} window"
										class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
									>
										<Icon name="i-lucide-x" class="size-3.5" />
									</button>
								</div>
								<label class="mt-1 flex items-center gap-2">
									<span class="text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
										>Strength</span
									>
									<input
										type="range"
										min="0.05"
										max="1"
										step="0.05"
										value={win.intensity}
										oninput={(e) => patchFxIntensity(index, Number(e.currentTarget.value))}
										onpointerdown={beginGesture}
										onchange={endGesture}
										class="min-w-0 flex-1 accent-warm-500"
									/>
								</label>
							</div>
						{/each}
					</div>
				</div>
			{:else}
				<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
					No windows yet — effects fire for ~0.6s from where you drop them and burn into the export.
					On video, scrub the playhead first; on stills they land at the frame you export.
				</p>
			{/if}

			<!-- Zoom punches (remix wire z): punch-in windows at the playhead —
			     they compose onto the stage framing live and burn into exports. -->
			<div>
				<div class="mb-1.5 flex items-center justify-between">
					<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						Zoom punches · {zoomWindows.length}/{MAX_ZOOM_WINDOWS}
					</p>
					<button
						type="button"
						onclick={addZoomWindow}
						class="rounded-full bg-warm-500/20 px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition active:scale-95"
					>
						+ At playhead
					</button>
				</div>
				{#if zoomWindows.length}
					<div class="flex flex-col gap-2">
						{#each zoomWindows as win, index (index)}
							<div class="rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-2">
								<div class="flex items-center gap-2">
									<span class="min-w-0 flex-1 truncate text-[12px] font-bold">
										Zoom {win.factor}×
									</span>
									<span
										class="shrink-0 font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums"
									>
										{(win.startMs / 1000).toFixed(1)}–{(win.endMs / 1000).toFixed(1)}s
									</span>
									<button
										type="button"
										onclick={() => removeZoomWindow(index)}
										aria-label="Remove zoom punch"
										class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
									>
										<Icon name="i-lucide-x" class="size-3.5" />
									</button>
								</div>
								<label class="mt-1 flex items-center gap-2">
									<span class="text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
										>Factor</span
									>
									<input
										type="range"
										min="1.25"
										max="4"
										step="0.25"
										value={win.factor}
										oninput={(e) => patchZoomFactor(index, Number(e.currentTarget.value))}
										onpointerdown={beginGesture}
										onchange={endGesture}
										class="min-w-0 flex-1 accent-warm-500"
									/>
								</label>
							</div>
						{/each}
					</div>
				{:else}
					<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
						Scrub to the hit moment, then add a punch — the stage zooms live (preview = export).
					</p>
				{/if}
			</div>

			<!-- Speed ramps (remix wire s): rate windows at the playhead — video
			     only; playback + export speed follow the curve. -->
			{#if mediaKind === 'video'}
				<div>
					<div class="mb-1.5 flex items-center justify-between">
						<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
							Speed ramps · {speedWindows.length}/{MAX_SPEED_WINDOWS}
						</p>
						<button
							type="button"
							onclick={addSpeedWindow}
							class="rounded-full bg-warm-500/20 px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition active:scale-95"
						>
							+ At playhead
						</button>
					</div>
					{#if speedWindows.length}
						<div class="flex flex-col gap-2">
							{#each speedWindows as win, index (index)}
								<div class="rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-2">
									<div class="flex items-center gap-2">
										<span class="min-w-0 flex-1 truncate text-[12px] font-bold">
											{win.rate}× ramp
										</span>
										<span
											class="shrink-0 font-mono text-[10.5px] text-[var(--ui-text-muted)] tabular-nums"
										>
											{(win.startMs / 1000).toFixed(1)}–{(win.endMs / 1000).toFixed(1)}s
										</span>
										<button
											type="button"
											onclick={() => removeSpeedWindow(index)}
											aria-label="Remove speed ramp"
											class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
										>
											<Icon name="i-lucide-x" class="size-3.5" />
										</button>
									</div>
									<label class="mt-1 flex items-center gap-2">
										<span class="text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
											>Rate</span
										>
										<input
											type="range"
											min="0.25"
											max="4"
											step="0.25"
											value={win.rate}
											oninput={(e) => patchSpeedRate(index, Number(e.currentTarget.value))}
											onpointerdown={beginGesture}
											onchange={endGesture}
											class="min-w-0 flex-1 accent-warm-500"
										/>
									</label>
								</div>
							{/each}
						</div>
					{:else}
						<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
							Ramps multiply the clip's speed over their span — slow-mo 0.25× to 4×, in preview and
							export alike.
						</p>
					{/if}
				</div>
			{/if}
		</div>
	</StudioSheet>

	<!-- Templates sheet (`?panel=templates`): save the current layout (with
	     timed extras) and apply saved layouts + built-in starters — the same
	     store + factories the desktop studio and /studio home use. -->
	<StudioSheet
		open={panel === 'templates'}
		title="Layouts"
		icon="i-lucide-layout-template"
		onclose={closeSheet}
	>
		<div class="flex flex-col gap-4">
			<!-- Save current layout -->
			<div class="rounded-xl bg-[var(--ui-bg-muted)] p-2.5">
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Save this layout
				</p>
				<div class="flex gap-2">
					<input
						type="text"
						bind:value={templateName}
						maxlength="40"
						placeholder={overlays.length ? 'Layout name (optional)' : 'Add a caption first'}
						disabled={!overlays.length}
						class="h-10 min-w-0 flex-1 rounded-lg bg-[var(--ui-bg-muted)] px-3 text-[13px] outline-none placeholder:text-[var(--ui-text-muted)]"
					/>
					<button
						type="button"
						onclick={saveCurrentTemplate}
						disabled={!overlays.length}
						class="h-10 shrink-0 rounded-full bg-[var(--brand-fill)] px-4 text-[12.5px] font-bold text-white transition active:scale-95 disabled:opacity-40"
					>
						Save
					</button>
				</div>
				<p class="mt-1.5 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
					Captions, sound cues, effect tracks and sticker layers ride the layout — reuse them on any
					media.
				</p>
			</div>

			<!-- Saved layouts -->
			{#if memeTemplates.list.length}
				<div>
					<p
						class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
					>
						Your layouts · {memeTemplates.list.length}
					</p>
					<div class="flex flex-col gap-1.5">
						{#each memeTemplates.list as tpl (tpl.id)}
							<div
								class="flex items-center gap-2 rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-1.5"
							>
								<button
									type="button"
									onclick={() => applySavedTemplate(tpl)}
									class="flex min-w-0 flex-1 items-center gap-2 text-left transition active:scale-[0.98]"
									title="Apply “{tpl.label}”"
								>
									<span
										class="grid size-7 shrink-0 place-items-center rounded-md bg-warm-500/15 text-[var(--ui-text)]"
										aria-hidden="true"
									>
										<Icon name={tpl.icon} class="size-3.5" />
									</span>
									<span class="min-w-0 flex-1 truncate text-[12px] font-bold">{tpl.label}</span>
									<span class="shrink-0 text-[10px] text-[var(--ui-text-muted)]">
										{tpl.overlays.length} caption{tpl.overlays.length === 1 ? '' : 's'}
									</span>
								</button>
								<button
									type="button"
									onclick={() => {
										memeTemplates.remove(tpl.id);
										haptic();
									}}
									aria-label="Delete layout {tpl.label}"
									class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
								>
									<Icon name="i-lucide-trash-2" class="size-3.5" />
								</button>
								<button
									type="button"
									onclick={() => void shareSavedTemplate(tpl.id)}
									disabled={!!sharedTemplatesStore.sharingId}
									aria-label="Share layout {tpl.label}"
									title="Share with other bitz creators"
									class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-primary-400 disabled:opacity-40"
								>
									<Icon name="i-lucide-share-2" class="size-3.5" />
								</button>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Built-in starters -->
			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Starters
				</p>
				<div class="grid grid-cols-3 gap-2">
					{#each TEMPLATES as tpl (tpl.id)}
						<button
							type="button"
							onclick={() => applyStarterTemplate(tpl)}
							title="{tpl.label} — {tpl.hint}"
							class="flex flex-col items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] px-1 py-2.5 transition active:scale-90"
						>
							<Icon name={tpl.icon} class="size-5 text-[var(--brand-text)]" />
							<span class="text-[9.5px] leading-tight font-bold text-[var(--ui-text)]"
								>{tpl.label}</span
							>
						</button>
					{/each}
				</div>
			</div>

			<!-- Community marketplace (shared layouts over kind 30078): same
			     store + zap-unlock flow as the desktop market dialog. -->
			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Community
				</p>
				<div class="mb-2 flex flex-wrap gap-1.5">
					{#each TEMPLATE_CATEGORIES as cat (cat.id)}
						<button
							type="button"
							onclick={() => templateMarketplace.setCategory(cat.id)}
							class="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition {templateMarketplace.activeCategory ===
							cat.id
								? 'bg-[var(--accent-fill)] text-white'
								: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)]'}"
						>
							<Icon name={cat.icon} class="size-3.5" />
							{cat.label}
						</button>
					{/each}
				</div>

				{#if sharedTemplatesStore.loading}
					<div class="flex h-24 items-center justify-center text-[var(--ui-text-muted)]">
						<Icon name="i-lucide-loader-circle" class="size-6 animate-spin" />
					</div>
				{:else if !templateMarketplace.rows.length}
					<div class="flex h-24 flex-col items-center justify-center gap-1.5 text-center">
						<Icon name="i-lucide-store" class="size-6 text-[var(--ui-text-muted)]" />
						<p class="text-[11.5px] text-[var(--ui-text-muted)]">
							Nothing here yet — share a layout and be the first
						</p>
					</div>
				{:else}
					<div class="flex max-h-64 scrollbar-thin flex-col gap-1.5 overflow-y-auto">
						{#each templateMarketplace.rows as row (row.template.eventId)}
							{@const t = row.template}
							<div
								class="flex items-center gap-2 rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-1.5"
							>
								<span
									class="grid size-7 shrink-0 place-items-center rounded-full bg-primary-500/15 text-primary-400"
									aria-hidden="true"
								>
									<Icon name={t.icon} class="size-3.5" />
								</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-[12px] font-bold">
										{t.label}
										{#if row.own}<span class="text-[9px] text-[var(--ui-text-muted)]">· yours</span
											>{/if}
									</span>
									<span
										class="flex items-center gap-1 truncate text-[10px] text-[var(--ui-text-muted)]"
									>
										<Avatar pubkey={t.creatorPubkey} size={12} />
										{profiles.displayName(t.creatorPubkey) || shortKey(t.creatorPubkey)}
									</span>
								</span>
								{#if row.unlocked}
									<button
										type="button"
										onclick={() => useSharedTemplate(t.eventId)}
										class="shrink-0 rounded-full bg-warm-500/20 px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition active:scale-95"
									>
										Use
									</button>
								{:else if row.priceSats > 0}
									<button
										type="button"
										onclick={() => templateMarketplace.startZap(t)}
										disabled={!!templateMarketplace.zapTarget}
										class="flex shrink-0 items-center gap-1 rounded-full bg-primary-500/20 px-2.5 py-1 text-[10.5px] font-bold text-primary-400 transition active:scale-95 disabled:opacity-40"
									>
										<Icon name="i-lucide-zap" class="size-3" />
										{row.priceSats} sats
									</button>
								{:else}
									<button
										type="button"
										onclick={() => useSharedTemplate(t.eventId)}
										class="shrink-0 rounded-full bg-warm-500/20 px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition active:scale-95"
									>
										Free
									</button>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</StudioSheet>

	<!-- Zap unlock for a priced community layout (shared NoteZapDialog flow):
	     paid → unlock recorded + imported into Your layouts. -->
	{#if templateMarketplace.zapTarget}
		{@const target = templateMarketplace.zapTarget}
		<NoteZapDialog
			open={true}
			recipientPubkey={target.creatorPubkey}
			lightningAddress={profiles.get(target.creatorPubkey)?.lud16 ?? ''}
			eventId={target.eventId}
			eventKind={30078}
			dialogZIndex={120}
			onPaid={() => void templateMarketplace.completeZap()}
			onClose={() => templateMarketplace.clearZap()}
		/>
	{/if}

	<!-- Canvas sheet (`?panel=canvas` — artboards + framing, Phase 5): the
	     same ARTBOARDS presets as the desktop studio; the picked board drives
	     BOTH the preview stage and the burned export (cover-fit crop). -->
	<StudioSheet open={panel === 'canvas'} title="Canvas" icon="i-lucide-frame" onclose={closeSheet}>
		<div class="flex flex-col gap-4">
			<div>
				<p class="mb-2 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Format
				</p>
				<div class="grid grid-cols-3 gap-2">
					{#each ARTBOARDS as board (board.id)}
						{@const aspect = board.w > 0 ? board.w / board.h : stageAspect}
						<button
							type="button"
							onclick={() => setArtboard(board.id)}
							aria-pressed={artboardId === board.id}
							class="flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2.5 transition active:scale-95 {artboardId ===
							board.id
								? 'border-warm-500 bg-warm-500/15'
								: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-accented)]'}"
						>
							<span class="grid h-11 place-items-center" aria-hidden="true">
								<span
									class="block rounded-[3px] border {artboardId === board.id
										? 'border-warm-400 bg-warm-500/30'
										: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-accented)]'}"
									style="height:44px; width:{Math.min(96, Math.max(14, 44 * aspect))}px"
								></span>
							</span>
							<span class="text-[11.5px] font-bold">{board.label}</span>
							<span class="text-center text-[9px] leading-tight text-[var(--ui-text)]"
								>{board.hint}</span
							>
						</button>
					{/each}
				</div>
			</div>

			<div>
				<div class="flex items-center justify-between gap-2">
					<div class="min-w-0">
						<p class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
							Crop guides
						</p>
						<p class="mt-0.5 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
							See what a 4:5 feed and 1:1 crop keep before publishing.
							{#if captionsOutsideFeed}
								<span class="font-bold text-[var(--tone-warning-text)]">
									{captionsOutsideFeed} caption{captionsOutsideFeed === 1 ? '' : 's'} would be cut.
								</span>
							{/if}
						</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={showCropGuides}
						aria-label="Show crop guides"
						onclick={() => {
							showCropGuides = !showCropGuides;
							try {
								localStorage.setItem(CROP_GUIDES_KEY, showCropGuides ? '1' : '0');
							} catch {
								/* prefs are best-effort */
							}
						}}
						class="inline-flex h-6 w-11 shrink-0 items-center rounded-full px-0.5 transition {showCropGuides
							? 'justify-end bg-warm-500'
							: 'justify-start bg-[var(--ui-bg-accented)]'}"
					>
						<span
							class="size-5 rounded-full shadow-sm {showCropGuides
								? 'bg-white'
								: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
						></span>
					</button>
				</div>
			</div>

			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Background
				</p>
				<div class="flex flex-wrap items-center gap-2">
					{#each BLANK_CANVAS_COLORS as color (color)}
						<button
							type="button"
							aria-label="Set the background to {color}"
							title={color}
							onclick={() => void applyBackgroundColor(color)}
							class="size-8 rounded-full border transition active:scale-90 {blankBg === color
								? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-black/40'
								: ''} border-[var(--ui-border-muted)]"
							style="background:{color};"
						></button>
					{/each}
					<label
						class="relative grid size-8 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed transition active:scale-90 {blankBg &&
						!BLANK_CANVAS_COLORS.includes(blankBg)
							? 'border-warm-500 ring-2 ring-warm-500 ring-offset-1 ring-offset-black/40'
							: 'border-[var(--ui-border-muted)]'}"
						title="Custom background color"
						style={blankBg && !BLANK_CANVAS_COLORS.includes(blankBg)
							? `background:${blankBg};`
							: ''}
					>
						{#if !(blankBg && !BLANK_CANVAS_COLORS.includes(blankBg))}
							<Icon name="i-lucide-pipette" class="size-3.5 text-[var(--ui-text-muted)]" />
						{/if}
						<input
							type="color"
							class="absolute inset-0 size-full cursor-pointer opacity-0"
							aria-label="Custom background color"
							oninput={(e) => {
								const color = e.currentTarget.value;
								if (/^#[0-9a-f]{6}$/i.test(color)) void applyBackgroundColor(color);
							}}
						/>
					</label>
				</div>
				<p class="mt-1.5 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
					A color replaces the media with a blank canvas — captions, drawings and sounds stay.
				</p>
			</div>

			<div>
				<label class="flex flex-col gap-1.5">
					<span class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
						Zoom · {zoom.toFixed(2)}×
					</span>
					<input
						type="range"
						min="1"
						max="4"
						step="0.05"
						value={zoom}
						oninput={(e) => setZoom(Number(e.currentTarget.value))}
						class="accent-warm-500"
					/>
				</label>
				<p class="mt-1 text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
					Zoomed past 1×, drag the canvas to reframe. Captions stay fixed to the frame.
				</p>
				<button
					type="button"
					onclick={() => {
						setZoom(1);
						pan = { x: 0, y: 0 };
					}}
					class="mt-2 w-full rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[13px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
				>
					Reset framing
				</button>
			</div>

			<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
				The picked format crops the media to fill (cover-fit) and burns into the export — the same
				presets as the desktop studio.
			</p>
		</div>
	</StudioSheet>

	<!-- Draw sheet (`?panel=draw` — Phase 5): pen/marker/eraser + shapes,
	     colors, size, stroke undo/redo and clear. "Draw on canvas" toggles
	     the surface; Done keeps drawing with the picked tools. -->
	<StudioSheet open={panel === 'draw'} title="Draw" icon="i-lucide-pencil" onclose={closeSheet}>
		<div class="flex flex-col gap-4">
			<button
				type="button"
				onclick={() => (drawActive = !drawActive)}
				aria-pressed={drawActive}
				class="flex items-center justify-between rounded-xl bg-[var(--ui-bg-accented)] px-3.5 py-3 text-left transition active:scale-[0.98]"
			>
				<span class="flex items-center gap-2.5">
					<span
						class="grid size-9 place-items-center rounded-lg {drawActive
							? 'bg-warm-500/20 text-[var(--ui-text)]'
							: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)]'}"
					>
						<Icon name="i-lucide-pencil-line" class="size-4.5" />
					</span>
					<span>
						<span class="block text-[13px] font-bold">Draw on canvas</span>
						<span class="block text-[11px] text-[var(--ui-text-muted)]">
							{drawActive
								? 'Drawing — strokes land under your captions'
								: 'Off — tap to start drawing'}
						</span>
					</span>
				</span>
				<span
					class="inline-flex h-6 w-11 shrink-0 items-center rounded-full px-0.5 transition {drawActive
						? 'justify-end bg-warm-500'
						: 'justify-start bg-[var(--ui-bg-accented)]'}"
				>
					<span
						class="size-5 rounded-full shadow-sm {drawActive
							? 'bg-white'
							: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
					></span>
				</span>
			</button>

			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Tool
				</p>
				<div class="grid grid-cols-4 gap-2">
					{#each DRAW_TOOLS as dt (dt.id)}
						<button
							type="button"
							onclick={() => (drawingTool = dt.id)}
							aria-pressed={drawingTool === dt.id}
							class="flex flex-col items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] py-2.5 transition active:scale-90 {drawingTool ===
							dt.id
								? 'ring-2 ring-warm-500'
								: ''}"
						>
							<Icon name={dt.icon} class="size-5" />
							<span class="text-[9.5px] font-bold">{dt.label}</span>
						</button>
					{/each}
				</div>
			</div>

			<div>
				<p class="mb-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Color
				</p>
				<div class="flex flex-wrap gap-2">
					{#each MEME_COLORS as color (color)}
						<button
							type="button"
							aria-label="Color {color}"
							onclick={() => (drawingColor = color)}
							class="size-8 rounded-full border-2 transition active:scale-90 {drawingColor === color
								? 'border-warm-500 ring-2 ring-warm-500/60'
								: 'border-[var(--ui-border-muted)]'}"
							style="background:{color}"
						></button>
					{/each}
				</div>
			</div>

			<label class="flex flex-col gap-1.5">
				<span class="text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Size · {(drawingWidth * 100).toFixed(1)}
				</span>
				<input
					type="range"
					min="0.004"
					max="0.05"
					step="0.002"
					value={drawingWidth}
					oninput={(e) => (drawingWidth = Number(e.currentTarget.value))}
					class="accent-warm-500"
				/>
			</label>

			<div class="flex gap-2">
				<button
					type="button"
					onclick={undoDrawing}
					disabled={drawingUndoDepth === 0}
					class="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] disabled:opacity-40"
				>
					<Icon name="i-lucide-undo-2" class="size-4" /> Undo
				</button>
				<button
					type="button"
					onclick={redoDrawing}
					disabled={drawingRedoDepth === 0}
					class="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ui-bg-accented)] py-2.5 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] disabled:opacity-40"
				>
					<Icon name="i-lucide-redo-2" class="size-4" /> Redo
				</button>
				<button
					type="button"
					onclick={clearDrawings}
					disabled={!drawingGroups.length}
					class="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--tone-error-bg,rgba(239,68,68,0.16))] py-2.5 text-[12px] font-bold text-[var(--tone-error-text,#ef4444)] transition active:scale-[0.98] disabled:opacity-40"
				>
					<Icon name="i-lucide-trash-2" class="size-4" /> Clear
				</button>
			</div>

			<button
				type="button"
				onclick={closeSheet}
				class="w-full rounded-full bg-[var(--brand-fill)] py-3 text-[14px] font-bold text-white transition active:scale-[0.98]"
			>
				{drawActive ? 'Done — keep drawing' : 'Done'}
			</button>
		</div>
	</StudioSheet>

	<!-- Drafts sheet (`?panel=drafts` — docs/ui/edit2.html draft grid):
	     resume any WIP slot in place, start fresh, or discard. Resuming banks
	     the current canvas first, so switching drafts never loses work. -->
	<StudioSheet
		open={panel === 'drafts'}
		title="Drafts"
		icon="i-lucide-folder-open"
		onclose={closeSheet}
	>
		<div class="flex flex-col gap-3">
			<button
				type="button"
				onclick={() => void startFreshDraft()}
				class="flex items-center gap-3 rounded-xl border border-dashed border-[var(--ui-border-muted)] bg-[var(--ui-bg-accented)] px-3.5 py-3 text-left transition active:scale-[0.98]"
			>
				<span
					class="grid size-10 shrink-0 place-items-center rounded-lg bg-warm-500/15 text-[var(--ui-text)]"
				>
					<Icon name="i-lucide-plus" class="size-5" />
				</span>
				<span class="min-w-0">
					<span class="block text-[13px] font-bold">New draft</span>
					<span class="block text-[11px] text-[var(--ui-text-muted)]"
						>Clear the canvas and start fresh</span
					>
				</span>
			</button>

			{#if memeSlots.list.length}
				<div class="grid grid-cols-2 gap-2.5">
					{#each memeSlots.list as slot (slot.id)}
						{@const thumb = slot.media?.previewDataUrl ?? slot.media?.dataUrl ?? null}
						{@const cues = slot.sfxCues.length}
						<div
							class="relative overflow-hidden rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-accented)]"
						>
							<button
								type="button"
								onclick={() => void resumeDraft(slot.id)}
								title="Resume “{slot.label}”"
								class="block w-full text-left transition active:scale-[0.98]"
							>
								<span
									class="relative block aspect-[3/4] w-full overflow-hidden bg-[var(--ui-bg-muted)]"
								>
									{#if thumb}
										<img src={thumb} alt="" class="size-full object-cover" />
									{:else}
										<span class="grid size-full place-items-center text-[var(--ui-text-muted)]">
											{#if slot.mediaKindValue === 'video'}
												<Icon name="i-lucide-film" class="size-6" />
											{:else if slot.mediaKindValue === 'image'}
												<Icon name="i-lucide-image" class="size-6" />
											{:else}
												<Icon name="i-lucide-type" class="size-6" />
											{/if}
										</span>
									{/if}
									<span
										class="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-[var(--ui-bg-muted)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--ui-text)]"
									>
										<Icon name="i-lucide-zap" class="size-2.5 text-[var(--brand-text)]" /> Draft
									</span>
									{#if slot.id === resumedSlotId}
										<span
											class="absolute top-1 left-1 rounded-full bg-[var(--brand-fill)] px-1.5 py-0.5 text-[9px] font-bold text-white"
											>Editing</span
										>
									{/if}
								</span>
								<span class="block px-2 pt-1.5 pb-2">
									<span class="block truncate text-[11.5px] font-bold">{slot.label}</span>
									<span class="block truncate text-[10px] text-[var(--ui-text-muted)]">
										{slot.overlays.length} caption{slot.overlays.length === 1 ? '' : 's'}{cues
											? ` · ${cues} cue${cues === 1 ? '' : 's'}`
											: ''} · {agoLabel(slot.savedAt)}
									</span>
								</span>
							</button>
							<button
								type="button"
								onclick={() => discardDraft(slot.id)}
								aria-label="Delete draft {slot.label}"
								class="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-[var(--ui-bg-muted)] text-[var(--ui-text)] backdrop-blur transition hover:text-[var(--tone-error-text,#ef4444)] active:scale-90"
							>
								<Icon name="i-lucide-trash-2" class="size-3" />
							</button>
						</div>
					{/each}
				</div>
			{:else}
				<p class="py-6 text-center text-[12.5px] text-[var(--ui-text-muted)]">
					No drafts yet — exit with work on the canvas and it auto-saves here.
				</p>
			{/if}
		</div>
	</StudioSheet>

	<!-- Publish sheet (docs/ui/edit3.html Screen 6). Tokened light/dark:
	     every surface uses --ui-* vars so the light theme is readable, and the
	     publish CTA rides a sticky footer instead of scrolling out of reach. -->
	<StudioSheet
		open={panel === 'publish'}
		title="New post"
		icon="i-lucide-send"
		onclose={closeSheet}
		sheetClass="max-h-[92%]"
		bodyClass="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-0 pb-0"
	>
		<div class="flex min-h-0 flex-1 flex-col">
			<div class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-3">
				<!-- Preview + caption -->
				<div class="flex gap-3">
					<div
						class="relative h-32 w-24 shrink-0 overflow-hidden rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-accented)]"
					>
						{#if mediaUrl}
							<img
								src={mediaUrl}
								alt={altText.trim() || altSuggestion}
								class="size-full object-cover"
								style="filter:{lookCss}"
							/>
							{#if mediaKind === 'video'}
								<span
									class="absolute inset-0 grid place-items-center bg-[var(--ui-bg-muted)]"
									aria-hidden="true"
								>
									<Icon name="i-lucide-play" class="size-5 text-[var(--ui-text)]" />
								</span>
							{/if}
						{:else}
							<span class="grid size-full place-items-center text-[var(--ui-text-muted)]">
								<Icon name="i-lucide-image-plus" class="size-5" />
							</span>
						{/if}
					</div>
					<!-- Shared caption composer (desktop parity): limits + counter and
				     @mention autocomplete whose popup portals above the sheet. -->
					<div class="h-32 min-w-0 flex-1">
						<MemePostCaption
							bind:value={caption}
							bind:mentions={captionMentions}
							busy={publishBusy}
							onSubmit={publishNow}
						/>
					</div>
				</div>

				<!-- NIP-31 alt: the burned-in captions are pixels, so this is the
				     only description a screen reader receives. -->
				<div class="rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
					<div class="flex items-baseline justify-between gap-2">
						<span class="flex items-center gap-1.5 text-[12px] font-bold text-[var(--ui-text)]">
							<Icon name="i-lucide-accessibility" class="size-3.5 text-[var(--ui-text-muted)]" />
							Alt text
						</span>
						<span class="font-mono text-[10px] text-[var(--ui-text-muted)]"
							>{altText.length}/{ALT_MAX_CHARS}</span
						>
					</div>
					<textarea
						bind:value={altText}
						maxlength={ALT_MAX_CHARS}
						rows="2"
						disabled={publishBusy}
						placeholder={altSuggestion}
						aria-label="Alt text (screen reader description)"
						class="mt-2 w-full resize-none rounded-lg bg-[var(--ui-bg)] px-2 py-1.5 text-[11.5px] leading-relaxed text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-muted)]"
					></textarea>
					<div class="mt-1.5 flex items-center justify-between gap-2">
						<span class="text-[10px] text-[var(--ui-text-muted)]">
							{altText.trim()
								? 'Rides the publish as a NIP-31 tag.'
								: 'Left empty, the suggestion above is published.'}
						</span>
						<button
							type="button"
							onclick={() => (altText = altSuggestion)}
							disabled={publishBusy || !altSuggestion || altText.trim() === altSuggestion}
							class="shrink-0 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10px] font-bold text-[var(--ui-text)] disabled:opacity-40"
							>Use suggestion</button
						>
					</div>
				</div>

				<!-- Tag pills (nostr t-tags, parsed from the caption). -->
				<div class="rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
					<div class="mb-2 flex flex-wrap gap-1.5">
						{#each captionTags as tag (tag)}
							<button
								type="button"
								onclick={() => removeTag(tag)}
								aria-label="Remove tag {tag}"
								class="flex items-center gap-1 rounded-md border border-warm-500/40 bg-warm-500/15 px-2 py-1 text-[11px] font-semibold text-[var(--ui-text)]"
							>
								#{tag}
								<Icon name="i-lucide-x" class="size-3 opacity-70" />
							</button>
						{/each}
						{#if !captionTags.length}
							<p class="text-[11px] text-[var(--ui-text-muted)]">
								No tags yet — they ride the post as Nostr t-tags.
							</p>
						{/if}
					</div>
					<div class="flex items-center gap-2 border-t border-[var(--ui-border-muted)] pt-2">
						<Icon name="i-lucide-hash" class="size-3.5 text-[var(--ui-text-muted)]" />
						<input
							type="text"
							bind:value={tagDraft}
							onkeydown={(e) => {
								if (e.key === ' ' || e.key === 'Enter') {
									e.preventDefault();
									addTag();
								}
							}}
							placeholder="Add tag and press space"
							disabled={publishBusy}
							class="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-muted)]"
						/>
					</div>
				</div>

				<!-- Destinations: segmented control with the kind hint underneath. -->
				<div>
					<p
						class="mb-1.5 text-[10.5px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						Publish to
					</p>
					<div class="flex gap-2">
						{#each DESTINATIONS as option (option.id)}
							{@const active = destinations.includes(option.id)}
							<button
								type="button"
								onclick={() => toggleDestination(option.id)}
								aria-pressed={active}
								title={option.hint}
								class="flex flex-1 flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-center transition active:scale-[0.98] {active
									? 'border-warm-500 bg-warm-500/10 text-[var(--ui-text)] shadow-sm'
									: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
							>
								<Icon
									name={option.icon}
									class="size-4 {active
										? 'text-[var(--brand-text)]'
										: 'text-[var(--ui-text-muted)]'}"
								/>
								<span class="text-[11.5px] font-bold">{option.label}</span>
							</button>
						{/each}
					</div>
				</div>

				<!-- Upload provider (desktop parity: BitOS server or a configured
			     provider — Blossom / Cloudinary / S3). -->
				<div>
					<p
						class="mb-1.5 text-[10.5px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						Upload via
					</p>
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							onclick={() => (selectedProvider = 'none')}
							aria-pressed={selectedProvider === 'none'}
							class="rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition active:scale-[0.98] {selectedProvider ===
							'none'
								? 'border-warm-500 bg-warm-500/10 text-[var(--ui-text)]'
								: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
						>
							BitOS server
						</button>
						{#each MEDIA_PROVIDERS as provider (provider.id)}
							{#if media.isConfigured(provider.id)}
								<button
									type="button"
									onclick={() => (selectedProvider = provider.id)}
									aria-pressed={selectedProvider === provider.id}
									class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition active:scale-[0.98] {selectedProvider ===
									provider.id
										? 'border-warm-500 bg-warm-500/10 text-[var(--ui-text)]'
										: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
								>
									<Icon name={provider.icon} class="size-3.5" />
									{provider.label}
								</button>
							{/if}
						{/each}
					</div>
				</div>

				<!-- Rare bitz PoW (NIP-13): mines inside postBitz before sign+broadcast —
			     only rides the bitz destination, like the desktop studio. -->
				{#if destinations.includes('bitz')}
					<div
						class="rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
					>
						<button
							type="button"
							onclick={() => {
								showPow = !showPow;
								// The switch promises mining; never leave it armed at 0 bits.
								if (showPow && pow < 8) pow = 20;
							}}
							aria-pressed={showPow}
							class="flex w-full items-center justify-between gap-2 text-left"
						>
							<span class="flex items-center gap-1.5 text-[12px] font-bold text-[var(--ui-text)]">
								<Icon name="i-lucide-pickaxe" class="size-3.5 text-[var(--brand-text)]" />
								Rare bitz — mine proof-of-work
							</span>
							<span
								class="inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition {showPow
									? 'justify-end bg-warm-500'
									: 'justify-start bg-[var(--ui-bg-accented)]'}"
							>
								<span
									class="size-4 rounded-full shadow-sm {showPow
										? 'bg-white'
										: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
								></span>
							</span>
						</button>
						{#if showPow}
							<div class="mt-2.5 flex flex-col gap-1.5">
								<span
									class="text-[10.5px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
								>
									Difficulty · {pow} bits · {powEstimateLabel(pow)}
								</span>
								<input
									type="range"
									min="8"
									max="32"
									step="1"
									value={pow}
									aria-label="Proof of Work difficulty"
									oninput={(e) => (pow = Number(e.currentTarget.value))}
									class="accent-warm-500"
								/>
								<!-- Named jumps: the slider alone is fiddly on a phone. -->
								<div class="flex flex-wrap gap-1.5">
									{#each [16, 20, 24] as bits (bits)}
										<button
											type="button"
											onclick={() => (pow = bits)}
											aria-pressed={pow === bits}
											class="rounded-full border px-2 py-1 text-[10px] font-bold transition {pow ===
											bits
												? 'border-warm-500 bg-warm-500/10 text-[var(--ui-text)]'
												: 'border-[var(--ui-border-muted)] text-[var(--ui-text-muted)]'}"
										>
											{bits} bits
										</button>
									{/each}
								</div>
								<span class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
									Higher = rarer and slower to mine. Progress shows live while publishing.
								</span>
							</div>
						{/if}
					</div>
				{/if}

				<!-- AI provenance (AI-004) — same advisory tag the desktop stamps. -->
				<button
					type="button"
					onclick={() => (aiAssisted = !aiAssisted)}
					aria-pressed={aiAssisted}
					class="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3 text-left"
				>
					<span class="flex items-center gap-1.5 text-[12px] font-bold text-[var(--ui-text)]">
						<Icon name="i-lucide-bot" class="size-3.5 text-[var(--ui-text-muted)]" />
						Made with AI assistance
					</span>
					<span
						class="inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition {aiAssisted
							? 'justify-end bg-warm-500'
							: 'justify-start bg-[var(--ui-bg-accented)]'}"
					>
						<span
							class="size-4 rounded-full shadow-sm {aiAssisted
								? 'bg-white'
								: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
						></span>
					</span>
				</button>

				<!-- Value-split manifest (CRE-008): rows must total exactly 10,000 bps —
			     the live counter gates the publish button until they do. -->
				<div class="rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
					<button
						type="button"
						onclick={() => (splitsOpen = !splitsOpen)}
						aria-pressed={splitsOpen}
						class="flex w-full items-center justify-between gap-2 text-left"
					>
						<span class="flex items-center gap-1.5 text-[12px] font-bold text-[var(--ui-text)]">
							<Icon name="i-lucide-git-fork" class="size-3.5 text-[var(--brand-text)]" />
							Value splits
							{#if splitRows.length}
								<span class="font-mono text-[10px] text-[var(--ui-text-muted)]">
									{splitTotal.toLocaleString()}/{TOTAL_BASIS_POINTS.toLocaleString()} bps
									{#if splitCheck.ok}✓{:else}(–{(
											TOTAL_BASIS_POINTS - splitTotal
										).toLocaleString()}){/if}
								</span>
							{/if}
						</span>
						<span
							class="inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition {splitsOpen
								? 'justify-end bg-warm-500'
								: 'justify-start bg-[var(--ui-bg-accented)]'}"
						>
							<span
								class="size-4 rounded-full shadow-sm {splitsOpen
									? 'bg-white'
									: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
							></span>
						</span>
					</button>
					{#if splitsOpen}
						<div class="mt-2 flex flex-col gap-2">
							{#each splitRows as row, index (index)}
								<div class="rounded-lg bg-[var(--ui-bg)] p-2">
									<div class="flex items-center gap-2">
										<select
											value={row.role}
											onchange={(e) => {
												const rows = [...splitRows];
												rows[index] = { ...row, role: e.currentTarget.value as SplitRow['role'] };
												splitRows = rows;
											}}
											class="h-8 min-w-0 flex-1 rounded-lg bg-[var(--ui-bg)] px-1.5 text-[11px] font-semibold text-[var(--ui-text)] outline-none"
											aria-label="Split role"
										>
											{#each SPLIT_ROLES as role (role)}
												<option value={role}>{role.replace(/_/g, ' ')}</option>
											{/each}
										</select>
										<input
											type="number"
											min="0"
											max={TOTAL_BASIS_POINTS}
											value={row.basisPoints}
											oninput={(e) => {
												const rows = [...splitRows];
												rows[index] = { ...row, basisPoints: Number(e.currentTarget.value) || 0 };
												splitRows = rows;
											}}
											class="h-8 w-20 shrink-0 rounded-lg bg-[var(--ui-bg)] px-1.5 text-center font-mono text-[11px] font-bold text-[var(--ui-text)] outline-none"
											aria-label="Basis points"
										/>
										<button
											type="button"
											onclick={() => (splitRows = splitRows.filter((_, i) => i !== index))}
											aria-label="Remove split row"
											class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:text-[var(--tone-error-text,#ef4444)]"
										>
											<Icon name="i-lucide-x" class="size-3.5" />
										</button>
									</div>
									<input
										type="text"
										value={row.beneficiary ?? ''}
										maxlength="128"
										placeholder="npub… beneficiary (optional)"
										oninput={(e) => {
											const rows = [...splitRows];
											rows[index] = {
												...row,
												beneficiary: e.currentTarget.value.trim() || undefined
											};
											splitRows = rows;
										}}
										class="mt-1.5 h-8 w-full rounded-lg bg-[var(--ui-bg)] px-2 text-[11px] text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-muted)]"
										aria-label="Beneficiary"
									/>
								</div>
							{/each}
							<button
								type="button"
								onclick={() =>
									splitRows.length < 8 &&
									splitRows.push({ role: 'curator', basisPoints: 0 }) &&
									(splitRows = [...splitRows])}
								class="w-full rounded-full bg-[var(--ui-bg-accented)] py-2 text-[12px] font-bold text-[var(--ui-text)] transition active:scale-[0.98]"
							>
								+ Add split
							</button>
							<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
								{#if !splitRows.length}
									Optional on-chain value manifest — splits ride the bitz event tags.
								{:else if splitCheck.ok}
									✓ Totals 10,000 bps — rides the publish.
								{:else}
									Rows must total exactly {TOTAL_BASIS_POINTS.toLocaleString()} bps to ride — add
									{(TOTAL_BASIS_POINTS - splitTotal).toLocaleString()} more (publish is blocked until
									then).
								{/if}
							</p>
						</div>
					{/if}
				</div>

				<!-- License + sensitive -->
				<div class="flex gap-2">
					<label
						class="min-w-0 flex-1 rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
					>
						<span class="text-[11px] font-bold text-[var(--ui-text)]">Remix license</span>
						<select
							bind:value={license}
							disabled={publishBusy}
							class="mt-1 w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ui-text)] outline-none"
						>
							{#each LICENSE_OPTIONS as option (option.code)}
								<option value={option.code}>{option.label}</option>
							{/each}
						</select>
					</label>
					<button
						type="button"
						onclick={() => (sensitive = !sensitive)}
						aria-pressed={sensitive}
						class="flex w-28 shrink-0 flex-col items-start justify-center rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3 text-left"
					>
						<span class="flex items-center gap-1.5 text-[11px] font-bold text-[var(--ui-text)]">
							<Icon name="i-lucide-eye-off" class="size-3.5" /> Sensitive
						</span>
						<span
							class="mt-1.5 inline-flex h-5 w-9 items-center rounded-full px-0.5 transition {sensitive
								? 'justify-end bg-warm-500'
								: 'justify-start bg-[var(--ui-bg-accented)]'}"
						>
							<span
								class="size-4 rounded-full shadow-sm {sensitive
									? 'bg-white'
									: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
							></span>
						</span>
					</button>
				</div>

				<!-- Export-to-device (functional export of image / GIF / video): the
			     shared OUTPUT_FORMATS chips pick the format, the download/share
			     button renders with the SAME pipeline as publishing. -->
				<div class="rounded-2xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
					<!-- Secondary job: collapsed by default so publishing stays the
					     one obvious action on a phone. -->
					<button
						type="button"
						onclick={() => (exportOpen = !exportOpen)}
						aria-expanded={exportOpen}
						class="flex w-full items-center justify-between gap-2 text-left"
					>
						<span class="flex items-center gap-1.5 text-[12px] font-bold text-[var(--ui-text)]">
							<Icon name="i-lucide-download" class="size-3.5 text-[var(--ui-text-muted)]" />
							Save to device
						</span>
						<span
							class="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--ui-text-muted)]"
						>
							{outputFormatLabel}
							<Icon
								name="i-lucide-chevron-down"
								class="size-3.5 transition-transform {exportOpen ? 'rotate-180' : ''}"
							/>
						</span>
					</button>
					{#if exportOpen}
						<div class="mt-1 mb-2 text-[10px] font-semibold text-[var(--ui-text-muted)]">
							Burns everything you see · same pipeline as publishing
						</div>
						<div
							class="flex gap-1 rounded-full bg-[var(--ui-bg)] p-0.5"
							role="group"
							aria-label="Export format"
						>
							{#each OUTPUT_FORMATS as format (format.id)}
								{@const disabled =
									format.id === 'gif' && mediaKind === 'video'
										? 'GIF export needs an image or GIF base'
										: format.id === 'video' && !canRenderVideoMeme()
											? "This browser can't record video"
											: ''}
								<button
									type="button"
									disabled={publishBusy || !!disabled}
									onclick={() => (exportFormat = format.id)}
									aria-pressed={exportFormat === format.id}
									title={disabled || format.hint}
									class="flex-1 rounded-full py-1.5 text-[12px] font-bold transition {exportFormat ===
									format.id
										? 'bg-[var(--brand-fill)] text-white'
										: disabled
											? 'cursor-not-allowed text-[var(--ui-text-muted)]'
											: 'text-[var(--ui-text-muted)]'} disabled:opacity-40"
								>
									{format.label}
								</button>
							{/each}
						</div>
						{#if mediaKind === 'image'}
							<div class="mt-1.5 flex items-center gap-2">
								<span
									class="w-14 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
									>Motion</span
								>
								<div class="flex flex-1 gap-1" role="group" aria-label="Still motion">
									{#each STILL_MOTIONS as motion (motion.id)}
										<button
											type="button"
											onclick={() => exportSettings.setStillMotion(motion.id)}
											disabled={publishBusy}
											aria-pressed={exportSettings.stillMotion === motion.id}
											title={motion.hint}
											class="flex-1 rounded-full py-1.5 text-[10.5px] font-bold transition {exportSettings.stillMotion ===
											motion.id
												? 'bg-[var(--brand-fill)] text-white'
												: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
										>
											{motion.label}
										</button>
									{/each}
								</div>
							</div>
						{/if}
						{#if outputFormatLabel === 'Image'}
							<div class="mt-2.5 flex items-center gap-2">
								<span
									class="w-14 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
									>Format</span
								>
								<div class="flex flex-1 gap-1" role="group" aria-label="Still format">
									{#each STILL_FORMAT_OPTIONS as option (option.id)}
										<button
											type="button"
											onclick={() => exportSettings.setStillFormat(option.id)}
											disabled={publishBusy}
											aria-pressed={exportSettings.stillFormat === option.id}
											title={option.hint}
											class="flex-1 rounded-full py-1.5 text-[11px] font-bold transition {exportSettings.stillFormat ===
											option.id
												? 'bg-[var(--brand-fill)] text-white'
												: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
										>
											{option.label}
										</button>
									{/each}
								</div>
							</div>
						{/if}
						{#if outputFormatLabel === 'Image' && exportSettings.stillFormat === 'jpeg'}
							<div class="mt-1.5 flex items-center gap-2">
								<span
									class="w-14 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
									>Quality</span
								>
								<div class="flex flex-1 gap-1" role="group" aria-label="Still quality">
									{#each EXPORT_IMAGE_QUALITY_OPTIONS as option (option.id)}
										<button
											type="button"
											onclick={() => exportSettings.setImageQuality(option.id)}
											disabled={publishBusy}
											aria-pressed={exportSettings.imageQuality === option.id}
											title={option.label}
											class="flex-1 rounded-full py-1.5 text-[11px] font-bold transition {exportSettings.imageQuality ===
											option.id
												? 'bg-[var(--brand-fill)] text-white'
												: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
										>
											{option.label}
										</button>
									{/each}
								</div>
							</div>
						{/if}
						{#if outputFormatLabel === 'Video'}
							<!-- Recording settings: the frame rate also defines the playhead's
							     frame grid, so it belongs next to Export. -->
							<div class="mt-2.5 flex items-center gap-2">
								<span
									class="w-14 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
									>Frame rate</span
								>
								<div class="flex flex-1 gap-1" role="group" aria-label="Video frame rate">
									{#each EXPORT_FPS_OPTIONS as fps (fps)}
										<button
											type="button"
											onclick={() => exportSettings.setFps(fps)}
											disabled={publishBusy}
											aria-pressed={exportSettings.fps === fps}
											class="flex-1 rounded-full py-1.5 font-mono text-[11px] font-bold transition {exportSettings.fps ===
											fps
												? 'bg-[var(--brand-fill)] text-white'
												: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
										>
											{fps}
										</button>
									{/each}
								</div>
							</div>
							<div class="mt-1.5 flex items-center gap-2">
								<span
									class="w-14 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)] uppercase"
									>Quality</span
								>
								<div class="flex flex-1 gap-1" role="group" aria-label="Video quality">
									{#each EXPORT_QUALITY_OPTIONS as option (option.id)}
										<button
											type="button"
											onclick={() => exportSettings.setQuality(option.id)}
											disabled={publishBusy}
											aria-pressed={exportSettings.quality === option.id}
											title="{option.label} · {option.mbps} Mbps"
											class="flex-1 rounded-full py-1.5 text-[11px] font-bold transition {exportSettings.quality ===
											option.id
												? 'bg-[var(--brand-fill)] text-white'
												: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)]'}"
										>
											{option.label}
										</button>
									{/each}
								</div>
							</div>
						{/if}
						<button
							type="button"
							onclick={() => void exportToDevice()}
							disabled={publishBusy || exporting || !mediaUrl}
							class="mt-2 flex w-full items-center justify-center gap-2 rounded-full border border-[var(--ui-border-accented)] bg-[var(--ui-bg)] py-2.5 text-[12.5px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] disabled:opacity-40"
						>
							<Icon name="i-lucide-download" class="size-4" />
							Export {outputFormatLabel} to device
						</button>
						{#if mediaKind === 'video'}
							<label
								class="mt-2 flex items-center justify-between gap-2 rounded-lg px-1 py-1 text-[11px] font-semibold text-[var(--ui-text-muted)]"
							>
								<span>Include the clip's own audio</span>
								<button
									type="button"
									onclick={() => (includeSourceAudio = !includeSourceAudio)}
									aria-checked={includeSourceAudio}
									role="switch"
									aria-label="Include the clip's own audio in exports"
									class="inline-flex h-5 w-9 items-center rounded-full px-0.5 transition {includeSourceAudio
										? 'justify-end bg-warm-500'
										: 'justify-start bg-[var(--ui-bg-accented)]'}"
								>
									<span
										class="size-4 rounded-full shadow-sm {includeSourceAudio
											? 'bg-white'
											: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
									></span>
								</button>
							</label>
						{/if}
					{/if}
				</div>
			</div>

			<!-- Sticky footer: the publish CTA never scrolls away on a phone. -->
			<div
				class="flex shrink-0 flex-col gap-2 border-t border-[var(--ui-border-muted)] bg-[var(--surface-bg)] pt-3 pb-3"
			>
				{#if !signedIn}
					<p class="px-1 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
						Publishing needs a Nostr key — save the draft or export to device meanwhile.
					</p>
				{/if}
				{#if captionsOutsideFeed > 0}
					<!-- Same count as the Canvas sheet switch and the desktop footer:
					     the feed re-frame is decided here, so the warning is here. -->
					<p class="mb-2 text-[11px] font-bold text-[var(--tone-warning-text)]">
						{captionsOutsideFeed} caption{captionsOutsideFeed === 1 ? '' : 's'} outside the 4:5 feed crop
						— {captionsOutsideFeed === 1 ? "it'll" : "they'll"} be cut in feed previews.
					</p>
				{/if}
				<div class="flex gap-2">
					<button
						type="button"
						onclick={() => void saveDraftAndExit()}
						disabled={publishBusy || (!mediaUrl && !overlays.length)}
						class="flex-1 rounded-full bg-[var(--ui-bg-accented)] py-3 text-[13px] font-bold text-[var(--ui-text)] transition active:scale-[0.98] disabled:opacity-40"
					>
						Save draft
					</button>
					{#if signedIn}
						<button
							type="button"
							onclick={publishNow}
							disabled={publishBusy || !mediaUrl}
							class="flex-[2] rounded-full bg-gradient-to-r from-[var(--brand-fill)] to-[var(--accent-fill)] py-3 text-[14px] font-bold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-40"
						>
							<span class="flex items-center justify-center gap-2">
								<Icon name="i-lucide-send" class="size-4" />
								Publish to Nostr
							</span>
						</button>
					{:else}
						<a
							href="/welcome"
							class="flex flex-[2] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[var(--brand-fill)] to-[var(--accent-fill)] py-3 text-[14px] font-bold text-white shadow-lg transition active:scale-[0.98]"
						>
							<Icon name="i-lucide-log-in" class="size-4" />
							Sign in to publish
						</a>
					{/if}
				</div>
			</div>
		</div>
	</StudioSheet>

	<!-- Publish progress overlay (docs/ui/edit3.html broadcast overlay). -->
	{#if publishBusy || pubPhase === 'done' || pubPhase === 'error'}
		<div
			class="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-6 bg-[#0b0f1a]/92 p-8 text-center text-white backdrop-blur-md"
			role="alertdialog"
			aria-live="assertive"
		>
			{#if pubPhase === 'done'}
				<div class="flex size-20 items-center justify-center rounded-full bg-green-500 text-4xl">
					<Icon name="i-lucide-check" class="size-9 text-white" />
				</div>
				<div>
					<h3 class="text-xl font-bold">Posted successfully!</h3>
					<p class="mt-1 text-[13px] text-white/50">Your meme is live on Nostr.</p>
					{#if renderedStats}
						<p class="mt-1 text-[12px] text-white/40 tabular-nums">{renderedStats}</p>
					{/if}
				</div>
				<button
					type="button"
					onclick={finishPublish}
					class="rounded-full bg-[var(--brand-fill)] px-8 py-3 text-[14px] font-bold text-white"
				>
					Done
				</button>
				{#if publishedEventId}
					{@const viewId = publishedEventId}
					<!-- Desktop parity: jump straight to the live post. -->
					<button
						type="button"
						onclick={() => {
							if (publishBusy) return;
							pubPhase = 'idle';
							goto(publishedKind === 'note' ? `/note/${viewId}` : `/bitz${bitzHashLink(viewId)}`);
						}}
						class="flex items-center gap-1.5 rounded-full bg-white/10 px-6 py-2.5 text-[13px] font-bold text-white/85 transition hover:text-white active:scale-95"
					>
						<Icon name="i-lucide-circle-play" class="size-4 text-warm-400" />
						{publishedKind === 'note' ? 'View note' : 'View in Bitz'}
					</button>
				{/if}
			{:else if pubPhase === 'error'}
				<div
					class="flex size-16 items-center justify-center rounded-full bg-[var(--tone-error-bg,rgba(239,68,68,0.16))] text-[var(--tone-error-text,#ef4444)]"
				>
					<Icon name="i-lucide-cloud-off" class="size-7" />
				</div>
				<div>
					<h3 class="text-lg font-bold">Couldn't publish</h3>
					<p class="mt-1 max-w-xs text-[12.5px] leading-relaxed text-white/50">{pubError}</p>
				</div>
				<div class="flex gap-2">
					<button
						type="button"
						onclick={() => (pubPhase = 'idle')}
						class="rounded-full bg-white/10 px-5 py-2.5 text-[13px] font-bold text-white/70"
					>
						Back
					</button>
					<button
						type="button"
						onclick={publishNow}
						class="rounded-full bg-[var(--brand-fill)] px-5 py-2.5 text-[13px] font-bold text-white"
					>
						Retry
					</button>
				</div>
			{:else}
				<div class="relative flex size-20 items-center justify-center">
					<Icon
						name="i-lucide-loader-circle"
						class="absolute size-20 animate-spin text-warm-500/40"
					/>
					<Icon name="i-lucide-zap" class="size-7 text-warm-500" />
				</div>
				<div>
					<h3 class="text-lg font-bold">{pubLabel}</h3>
					<p class="mt-1 text-[12px] text-white/40">
						{#if exporting}
							Burning in captions, layers & sounds — then it's handed to your device.
						{:else}
							Keep this tab open — signed & broadcast via your relays.
						{/if}
					</p>
				</div>
				<!-- Step chips: Render → Upload → Broadcast, current one lit (publish only). -->
				{#if !exporting}
					{@const steps = ['Render', 'Upload', 'Broadcast']}
					<div class="flex items-center gap-2" aria-hidden="true">
						{#each steps as step, i (step)}
							{@const isActive = pubStep.index === i + 1}
							{@const isDone = pubStep.index > i + 1}
							<div
								class="flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold tracking-wide uppercase transition-colors {isActive
									? 'bg-warm-500/20 text-warm-400'
									: isDone
										? 'bg-white/10 text-white/60'
										: 'text-white/25'}"
							>
								{#if isDone}
									<Icon name="i-lucide-check" class="size-3.5" />
								{:else if isActive}
									<span class="size-1.5 animate-pulse rounded-full bg-warm-400"></span>
								{/if}
								{step}
							</div>
						{/each}
					</div>
				{/if}
				<!-- Bar + numeric % (mapped into the current step's band). -->
				<div class="w-full max-w-[280px]">
					<div class="mb-1.5 flex items-baseline justify-between">
						<span class="text-[11px] font-semibold tracking-wider text-white/40 uppercase">
							{#if exporting}
								Rendering
							{:else}
								{pubStep.index === 1
									? 'Rendering'
									: pubStep.index === 2
										? 'Uploading'
										: 'Broadcasting'}
							{/if}
						</span>
						<span class="text-[15px] font-bold text-white tabular-nums">{pubPercentTotal}%</span>
					</div>
					<div class="h-2 w-full overflow-hidden rounded-full bg-white/15">
						<div
							class="h-full rounded-full bg-gradient-to-r from-warm-500 to-primary-500 transition-all duration-300"
							style="width:{pubPercentTotal}%"
						></div>
					</div>
					<!-- Rendered file vitals: size · resolution · duration. -->
					{#if renderedStats}
						<p class="mt-2 text-[12px] text-white/50 tabular-nums">{renderedStats}</p>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>
