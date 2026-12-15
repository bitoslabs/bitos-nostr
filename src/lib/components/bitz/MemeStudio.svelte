<script module lang="ts">
	import type { MemeImageOverlay as RemixLayerRef } from '$lib/meme/image-overlay';

	/** A pending remix handed over from the Bitz feed — consumed on open. */
	export interface RemixHandoff {
		eventId: string;
		pubkey: string;
		label?: string;
		mediaUrl: string;
		mediaType: 'video' | 'image';
		overlays: MemeTextOverlay[];
		sfxCues: MemeSfxCue[];
		/** Source color look (remix wire `l`) — applied on arrival. */
		lookId?: MemeLookId;
		/** Strength of that look (wire `li`, percent) — missing = full. */
		lookIntensity?: number;
		/** Manual colour correction (wire `ad`) — missing = neutral. */
		adjust?: unknown;
		relays?: string[];
		/** Source image layers (remix wire `g`) — optional, older events lack it. */
		imageLayers?: RemixLayerRef[];
		/** Source zoom windows (remix wire `z`) — optional, newer payload. */
		zoomWindows?: ZoomWindow[];
		/** Source frame-FX windows (remix wire `f`) — optional, newer payload. */
		fxWindows?: FrameFxWindow[];
		/** Source speed-ramp windows (remix wire `s`) — optional, newer payload. */
		speedWindows?: SpeedWindow[];
	}
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { identity } from '$lib/nostr/identity.svelte';
	import { relays } from '$lib/nostr/relays.svelte';
	import { lookupEventTags } from '$lib/nostr/pool';
	import { feed, type PowProgress } from '$lib/nostr/feed.svelte';
	import { SHORT_VIDEO_MAX_SECONDS } from '$lib/nostr/bitz-codec';
	import { stories } from '$lib/nostr/stories.svelte';
	import { media } from '$lib/stores/media.svelte';
	import type { UploadedMedia } from '$lib/media/uploaders';
	import { humanBytes } from '$lib/media/uploaders';
	import { powPrefs } from '$lib/stores/pow-prefs.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { soundIO } from '$lib/stores/meme-sound-io.svelte';
	import { bitzSession, type ReelNote } from '$lib/stores/bitz-session.svelte';
	import {
		encodeWav,
		extractVideoAudio,
		MAX_VIDEO_SOUND_SECONDS,
		monoMix,
		trimTo
	} from '$lib/meme/sound-from-video';
	import { sharedSoundsStore } from '$lib/stores/meme-shared-sounds.svelte';
	import { fetchSourceFile, MAX_SOURCE_BYTES } from '$lib/meme/source-fetch';
	import { memeTemplates } from '$lib/stores/meme-templates.svelte';
	import { aiAssistedTag } from '$lib/meme/ai-provenance';
	import { normalizeAltText, suggestAltText } from '$lib/meme/alt-text';
	import {
		sourceMonoPcm,
		cueTrackMonoPcm as cueTrackMonoPcmModule,
		libraryDecodeSound,
		buildSuggestionAudio,
		type MonoPcm,
		type MemeClipAnalysis
	} from '$lib/meme/suggestion-audio';
	import type { MemeSuggestion, ZoomWindow } from '$lib/ai/suggest';
	import type { SmartResolution } from '$lib/ai/smart-templates';
	import { AI_ENABLED } from '$lib/ai/config';
	import StudioAiPanel from '$lib/components/studio/ai/StudioAiPanel.svelte';
	import {
		createMemeDraftWriter,
		draftDrawingGroups,
		draftImageLayers,
		draftMediaFile,
		draftOverlays,
		draftSfxCues,
		mediaToDraftDataUrl,
		readMemeDraft
	} from '$lib/stores/meme-drafts';
	import { formatDuration } from '$lib/utils/format';
	import {
		DEFAULT_LINE_HEIGHT,
		DEFAULT_STROKE_WIDTH,
		MAX_OVERLAYS,
		normalizeOverlay,
		overlayVisibleAt,
		makeOverlay,
		type MemeFont,
		type MemeTextOverlay
	} from '$lib/meme/schema';
	import {
		CAPTION_BAR,
		CAPTION_OUTLINE_RING,
		captionAlignLayout,
		captionBarFill,
		captionOutlineColor
	} from '$lib/meme/caption-visual';
	import type {
		MemeToolHost,
		StudioAudioClip,
		StudioProposalBatch,
		StudioSnapshot
	} from '$lib/ai/tools/host';
	import {
		canRenderVideoMeme,
		grabVideoFrame,
		paintAll,
		paintImageOverlays,
		renderImageMeme,
		renderVideoMeme,
		targetSize,
		coverRect
	} from '$lib/meme/render';
	import {
		croppedLayerGeometry,
		imageOverlayVisibleAt,
		layerSrcOk,
		makeImageOverlay,
		MAX_IMAGE_OVERLAYS,
		MAX_IMAGE_OVERLAY_BYTES,
		wholeImageAspect,
		layerRenderKey,
		type MemeImageOverlay
	} from '$lib/meme/image-overlay';
	import {
		addEraseStroke,
		DEFAULT_ERASE_RADIUS,
		MAX_ERASE_STROKES,
		removeLastEraseStroke
	} from '$lib/meme/layer-erase';
	import { buddyFigure, isBuddySrc } from '$lib/meme/bitz-buddy';
	import { layerMotionCss, layerMotionOf } from '$lib/meme/layer-motion';
	import {
		canDecodeAnimatedWebp,
		canDecodeGif,
		decodeAnimatedWebp,
		decodeGif,
		isAnimatedWebp,
		paintGifFrameAt,
		type DecodedGif
	} from '$lib/meme/gif';
	import { planGifExport } from '$lib/meme/gif-export';
	import {
		CUSTOM_SOUND_KEY,
		MEME_SFX_IDS,
		type MemeSfxCue,
		type MemeSfxId,
		normalizeSfxCue,
		normalizeSfxCues
	} from '$lib/meme/schema';
	import { SFX_RECIPES } from '$lib/meme/sfx';
	import { SFX_LABELS as sfxLabels, SFX_DURATIONS as sfxDurations } from '$lib/meme/sound-catalog';
	import { cueTrackDurationSec } from '$lib/meme/cue-track';
	import {
		clipExportSec,
		clipExportWindows,
		clipIndexAtTimeline,
		clipsDuration,
		clipsExportDurationSec,
		makeVideoClip,
		moveClip,
		projectMediaWindowThroughClips,
		removeClip,
		retimeCuesToClips,
		sourceTimeAt,
		splitClipAt,
		clipDissolveSec,
		dipCoverageAt,
		dissolveCoverageAt,
		timelineTimeAt,
		type VideoClip
	} from '$lib/meme/video-clips';
	import MemeSoundDialog from '$lib/components/bitz/MemeSoundDialog.svelte';
	import MemeKaraokeText from '$lib/components/bitz/MemeKaraokeText.svelte';
	import {
		captionStyleOf,
		ensureKaraokeWindow,
		applyStyleToAll,
		type CaptionStyle
	} from '$lib/meme/caption-preset';
	import { groupNudgeDelta, nudgeDeltaFor, nudgeLayer, nudgeOverlay } from '$lib/meme/stage-nudge';
	import { CROP_GUIDES, captionsOutsideCrop, cropRectFor } from '$lib/meme/crop-guide';
	import {
		STILL_MOTION_DURATION_SEC,
		composeStillMotion,
		stillMotionAt
	} from '$lib/meme/still-motion';
	import { DEFAULT_BED_GAIN, normalizeBedGain, type MusicBedSettings } from '$lib/meme/music-bed';
	import {
		DEFAULT_ADJUST,
		composeMediaFilter,
		isNeutralAdjust,
		normalizeAdjust,
		type MemeAdjust
	} from '$lib/meme/media-filter';
	import MemeLookPicker from '$lib/components/bitz/MemeLookPicker.svelte';
	import MemeFxPicker from '$lib/components/bitz/MemeFxPicker.svelte';
	import MemeZoomPicker from '$lib/components/bitz/MemeZoomPicker.svelte';
	import MemeDraftsPanel from '$lib/components/bitz/MemeDraftsPanel.svelte';
	import MemeBuddyPicker from '$lib/components/bitz/MemeBuddyPicker.svelte';
	import MemeMediaHubDialog from '$lib/components/bitz/MemeMediaHubDialog.svelte';
	import { mediaLibrary } from '$lib/stores/media-library.svelte';
	import { encodeAnimatedGif, type GifEncodeFrame } from '$lib/meme/gif-encode';
	import { snapToCenter } from '$lib/meme/stage-snap';
	import {
		normalizeRect,
		pointInRect,
		rectContainsBox,
		type StageRect
	} from '$lib/meme/stage-marquee';
	import { exportSettings, stillEncode } from '$lib/stores/export-settings.svelte';
	import { stepFrames } from '$lib/meme/timecode';
	import { exportErrorMessage, exportImetaDuration } from '$lib/meme/export-support';
	import {
		composeZoomWithFraming,
		MAX_ZOOM_WINDOWS,
		normalizeZoomWindows,
		zoomTransformAt
	} from '$lib/meme/zoom-track';
	import {
		fxPreviewStyle,
		MAX_FX_WINDOWS,
		normalizeFxWindows,
		paintFxFrame,
		type FrameFxId,
		type FrameFxWindow
	} from '$lib/meme/fx-track';
	import {
		mediaMsToExportMs,
		MAX_SPEED_WINDOWS,
		normalizeSpeedWindows,
		rateAt,
		shiftCuesForExportWithSpeeds,
		type SpeedWindow
	} from '$lib/meme/speed-track';
	import MemeSpeedPicker from '$lib/components/bitz/MemeSpeedPicker.svelte';
	import { cueAudioTrack, paintMemeBase, recordMeme } from '$lib/meme/export-pipeline';
	import CueWaveform from '$lib/components/bitz/CueWaveform.svelte';
	import { soundLibrary, type LibrarySound } from '$lib/stores/meme-sounds.svelte';
	import { memeSlots, MAX_SLOT_BYTES } from '$lib/stores/meme-slots.svelte';
	import {
		LayerAssetCache,
		fetchLayerBlob,
		probeAspect
	} from '$lib/stores/meme-layer-assets.svelte';
	import { looksLikeSvg, rasterizeSvgBlob } from '$lib/meme/svg-layer';
	import { MemeBatchQueue } from '$lib/stores/meme-batch-queue.svelte';
	import {
		applyRemixPayload,
		remixTagsFor,
		rightsTagsFor,
		type RemixLicense,
		type RemixSource
	} from '$lib/meme/remix';
	import { splitsTagsFor, validateSplits, type SplitRow } from '$lib/meme/splits';
	import { remixChainOf } from '$lib/meme/remix';
	import { makeSticker } from '$lib/meme/stickers';
	import { fxTransformAt } from '$lib/meme/fx';
	import {
		clampDrawingDelta,
		drawingBounds,
		drawingsBounds,
		drawingVisibleAt,
		MAX_DRAWING_GROUPS,
		normalizeDrawingGroups,
		paintDrawingGroups,
		shiftDrawing,
		translateDrawingGroup,
		type DrawingGroup,
		type DrawingSmoothing,
		type DrawingStroke,
		type DrawingTool
	} from '$lib/meme/drawing';
	import MemeTimeline from '$lib/components/bitz/MemeTimeline.svelte';
	import { type GifChoice } from '$lib/components/feed/GifPicker.svelte';
	import { syncOverlaysToCues } from '$lib/meme/caption-sync';
	import { popovers } from '$lib/stores/popovers.svelte';
	import { recentHashtags } from '$lib/stores/recent-hashtags.svelte';
	import { hashtagsOf, POST_CAPTION_LIMIT } from '$lib/meme/post-draft';
	import {
		canvasFiltersSupported,
		MEME_LOOKS,
		memeLookCss,
		memeLookCssAt,
		memeLookIntensityOf,
		memeLookOf,
		type MemeLookId
	} from '$lib/meme/look';
	import { bitzHashLink } from '$lib/utils/bitz-links';
	import { rewriteMentions } from '$lib/utils/nip27';
	import type { TrackedMention } from '$lib/utils/mentions';
	import type { MemeMediaFormat } from '$lib/components/bitz/MemeStudioDropZone.svelte';
	import MemeBatchQueueBar from '$lib/components/bitz/MemeBatchQueueBar.svelte';
	import MemeStudioEmptyState from '$lib/components/bitz/MemeStudioEmptyState.svelte';
	import MemeStudioFooter from '$lib/components/bitz/MemeStudioFooter.svelte';
	import MemeDiscardDialog from '$lib/components/bitz/MemeDiscardDialog.svelte';
	import MemeLayerCropDialog from '$lib/components/bitz/MemeLayerCropDialog.svelte';
	import MemeTimelineDock from '$lib/components/bitz/MemeTimelineDock.svelte';
	import MemeStudioInputs from '$lib/components/bitz/MemeStudioInputs.svelte';
	import MemePublishOptions from '$lib/components/bitz/MemePublishOptions.svelte';
	import MemeShareSoundWidget from '$lib/components/bitz/MemeShareSoundWidget.svelte';
	import MemeTemplateSlotTools from '$lib/components/bitz/MemeTemplateSlotTools.svelte';
	import MemeInspectorPanel from '$lib/components/bitz/MemeInspectorPanel.svelte';
	import MemeExpertClipPanel from '$lib/components/bitz/MemeExpertClipPanel.svelte';
	import MemeStageMediaControls from '$lib/components/bitz/MemeStageMediaControls.svelte';
	import MemeDrawingSurface from '$lib/components/bitz/MemeDrawingSurface.svelte';
	import MemeEraseSurface from '$lib/components/bitz/MemeEraseSurface.svelte';
	import MemeTimelineQuickActions from '$lib/components/bitz/MemeTimelineQuickActions.svelte';
	import MemeTimelineImagePicker from '$lib/components/bitz/MemeTimelineImagePicker.svelte';
	import MemeImageLayerTools from '$lib/components/bitz/MemeImageLayerTools.svelte';
	import {
		ARTBOARD_KEY,
		ARTBOARDS,
		STAGE_ZOOM_KEY,
		STAGE_ZOOM_STEPS,
		TEMPLATES,
		type MemeArtboardId as ArtboardId,
		type MemeDestination as Destination,
		type MemeExportFormat,
		type MemeStudioPhase as Phase,
		type MemeStudioTemplate as Template,
		type MemeImageLayout,
		CROP_GUIDES_KEY
	} from '$lib/components/bitz/meme-studio-config';

	const DRAWING_RECENT_COLORS_KEY = 'bitos.meme-drawing-recent-colors.v1';
	const DRAWING_RECOMMENDED_COLORS = [
		'#ffffff',
		'#111827',
		'#ef4444',
		'#f97316',
		'#facc15',
		'#22c55e',
		'#06b6d4',
		'#3b82f6',
		'#8b5cf6',
		'#ec4899'
	] as const;
	const DRAWING_COLOR = /^#[0-9a-f]{6}$/i;

	/**
	 * Meme Studio — create video/image memes and publish them as standard
	 * Nostr media events. Overlays are burned into the pixels at export (image
	 * canvas / MediaRecorder), so the published kind-20/22 (Bitz feed) or
	 * kind-30315 story renders in *every* Nostr client with zero custom kinds.
	 *
	 * Stage is a true WYSIWYG 9:16 mirror of the Bitz player; overlays are
	 * draggable with pointer events and the schema is the versioned, portable
	 * `com.bitos.bitz.meme` project (persisted as a draft).
	 */
	let {
		open = $bindable(false),
		onposted = () => {},
		/** Handoff slot for the remix chain (bitz page → studio): the pending
		 * remix is consumed the next time the studio opens; media is fetched in
		 * the background and the source layout/cues are applied on arrival. */
		remixHandoff,
		/** Start-with-template handoff (studio home): overlay layout to apply
		 * once on open (fresh ids — the saved template stays re-usable). */
		templateHandoff,
		/** Resume-slot handoff (studio home): WIP slot id to restore on open. */
		slotHandoff,
		/** Sound handoff (Sounds page "Use sound"): stage the picked sound as
		 * the first cue the next time the studio opens. */
		soundHandoff
	}: {
		open?: boolean;
		onposted?: (eventId: string) => void;
		remixHandoff?: RemixHandoff | null;
		templateHandoff?: { id: string; overlays: MemeTextOverlay[] } | null;
		slotHandoff?: string | null;
		soundHandoff?: { kind: 'synth' | 'custom'; id: string; label?: string } | null;
	} = $props();

	// ---- media state ---------------------------------------------------------
	let file = $state<File | null>(null);
	let previewUrl = $state('');
	let mediaKind = $state<'image' | 'video' | null>(null);
	let meta = $state<{ width: number; height: number; duration?: number } | null>(null);
	let stageVideo = $state<HTMLVideoElement | null>(null);
	let stageImg = $state<HTMLImageElement | null>(null);
	let stageBox = $state<HTMLElement | null>(null);
	let gifStageCanvas = $state<HTMLCanvasElement | null>(null);

	// ---- Animated-image + SFX state (animated source / sound-effect cues) ------
	let gif = $state<DecodedGif | null>(null);
	/** Animated GIF/WebP sources behave like video for timing/SFX. */
	const animated = $derived(!!gif);
	let sfxCues = $state<MemeSfxCue[]>([]);
	let sfxMenuId = `meme-sfx-${Math.random().toString(36).slice(2, 8)}`;
	/** Sound studio dialog (picker + cue-sheet editor). */
	let soundDialogOpen = $state(false);
	let shareSoundDialogOpen = $state(false);
	let recordingPreflightOpen = $state(false);
	let recordingCapabilities = $state<{
		pointer: boolean;
		microphone: boolean;
		canvasCapture: boolean;
		mediaRecorder: boolean;
	} | null>(null);
	let performanceRecording = $state(false);
	let performanceCountdown = $state<number | null>(null);
	let performanceElapsedMs = $state(0);
	let performanceStartedAt = 0;
	let performanceFrame = 0;
	let performanceCountdownTimer: ReturnType<typeof setTimeout> | undefined;
	let performanceInitialDrawingIds = $state<string[]>([]);
	let performanceInitialCueIds = $state<string[]>([]);
	type PerformanceTake = {
		id: string;
		durationMs: number;
		drawingGroupIds: string[];
		cueIds: string[];
	};
	let performanceTakes = $state<PerformanceTake[]>([]);
	let performanceReviewId = $state<string | null>(null);
	const performanceReview = $derived(
		performanceTakes.find((take) => take.id === performanceReviewId) ?? null
	);
	/** Item windows (captions, layers, drawings, cues, zoom, fx) are stored in
	 *  SOURCE time. `stageSeconds` is the source clock in trim mode but the
	 *  concatenated EXPORT clock in expert mode, so every window check and
	 *  every stamp made at the playhead has to come through here — evaluating
	 *  `stageSeconds` directly fired captions at the wrong moment once clips
	 *  were cut or reordered. Pure (no element reads) so deriveds can use it. */
	function stageMediaMs(): number {
		if (mediaKind === 'video' && expertTimeline && videoClips.length) {
			const mapped = sourceTimeAt(videoClips, stageSeconds);
			return Math.max(0, Math.round((mapped?.sourceSec ?? 0) * 1000));
		}
		return Math.max(0, Math.round(stageSeconds * 1_000));
	}
	function performanceClockMs(): number {
		return performanceRecording ? performanceElapsedMs : stageMediaMs();
	}
	function stopPerformanceRecording() {
		if (performanceCountdownTimer !== undefined) {
			clearTimeout(performanceCountdownTimer);
			performanceCountdownTimer = undefined;
		}
		if (performanceFrame) cancelAnimationFrame(performanceFrame);
		performanceFrame = 0;
		performanceCountdown = null;
		if (!performanceRecording) return;
		performanceRecording = false;
		const take: PerformanceTake = {
			id: drawingId(),
			durationMs: performanceElapsedMs,
			drawingGroupIds: drawingGroups
				.filter((group) => !performanceInitialDrawingIds.includes(group.id))
				.map((group) => group.id),
			cueIds: sfxCues
				.filter((cue) => !performanceInitialCueIds.includes(cue.id))
				.map((cue) => cue.id)
		};
		performanceTakes = [...performanceTakes, take];
		performanceReviewId = take.id;
		toasts.success(`Performance take saved (${formatDuration(performanceElapsedMs / 1000)})`);
	}
	function discardPerformanceTake(id: string) {
		const take = performanceTakes.find((item) => item.id === id);
		if (!take) return;
		if (take.drawingGroupIds.length) snapshotDrawings();
		drawingGroups = drawingGroups.filter((group) => !take.drawingGroupIds.includes(group.id));
		sfxCues = sfxCues.filter((cue) => !take.cueIds.includes(cue.id));
		if (selectedDrawingGroupId && take.drawingGroupIds.includes(selectedDrawingGroupId)) {
			selectedDrawingGroupId = drawingGroups[0]?.id ?? null;
		}
		if (selectedCueId && take.cueIds.includes(selectedCueId)) selectedCueId = null;
		performanceTakes = performanceTakes.filter((item) => item.id !== id);
		if (performanceReviewId === id) performanceReviewId = null;
	}
	function retryPerformanceTake(id: string) {
		discardPerformanceTake(id);
		beginPerformanceCountdown();
	}
	function startPerformanceRecording() {
		performanceStartedAt = performance.now();
		performanceElapsedMs = 0;
		performanceInitialDrawingIds = drawingGroups.map((group) => group.id);
		performanceInitialCueIds = sfxCues.map((cue) => cue.id);
		stageSeconds = 0;
		previewSeconds = 0;
		if (stageVideo) {
			stageVideo.pause();
			stageVideo.currentTime = 0;
		}
		previewPlaying = false;
		performanceRecording = true;
		drawActive = true;
		const tick = () => {
			performanceElapsedMs = Math.max(0, Math.round(performance.now() - performanceStartedAt));
			stageSeconds = performanceElapsedMs / 1000;
			performanceFrame = requestAnimationFrame(tick);
		};
		performanceFrame = requestAnimationFrame(tick);
	}
	function beginPerformanceCountdown() {
		if (!recordingCapabilities?.pointer) {
			toasts.error('Pointer drawing is required to record a performance');
			return;
		}
		recordingPreflightOpen = false;
		performanceCountdown = 3;
		const next = () => {
			if (performanceCountdown === null) return;
			if (performanceCountdown <= 1) {
				performanceCountdownTimer = undefined;
				performanceCountdown = null;
				startPerformanceRecording();
				return;
			}
			performanceCountdown -= 1;
			performanceCountdownTimer = setTimeout(next, 1000);
		};
		performanceCountdownTimer = setTimeout(next, 1000);
	}
	function openRecordingPreflight() {
		// Capability inspection is permission-free. Microphone permission is only
		// requested later by the explicit Record action in Sound Studio.
		recordingCapabilities = {
			pointer: typeof PointerEvent !== 'undefined',
			microphone: !!navigator.mediaDevices?.getUserMedia,
			canvasCapture:
				typeof HTMLCanvasElement !== 'undefined' &&
				typeof HTMLCanvasElement.prototype.captureStream === 'function',
			mediaRecorder: typeof MediaRecorder !== 'undefined'
		};
		recordingPreflightOpen = true;
	}
	// --- AI-002 suggestion ladder (Mild/Funny/Chaos) -------------------------
	let suggestBusy = $state(false);
	let suggestionGroups = $state<MemeSuggestion[]>([]);
	/** AI Smart Templates (tp-2 p.558): trigger-rule resolutions ranked by
	 *  match — the “Production Bug 94%” cards of Auto Meme V2. */
	let smartMatches = $state<SmartResolution[]>([]);
	// ---- punchline zoom track (Auto Meme follow-through) ----------------------
	/** Face-anchored zoom windows in media time — the runnable counterpart of
	 *  the suggestion cards' "N zooms" line. Persisted + burned into exports
	 *  exactly like cues, so what the card promises is what the viewer sees. */
	let zoomWindows = $state<ZoomWindow[]>([]);
	/** Frame-FX windows (flash/glitch/shake/…) in media time — Meme Pack V1
	 *  Layer 2. Same covenant as zooms: normalized, capped, burned into every
	 *  export path + mirrored in the stage preview (CSS). */
	let fxWindows = $state<FrameFxWindow[]>([]);
	// Speed ramps: remix round-trip today (wire `s`); editing UI is V2 per the
	// speed-track plan (browser recorders stay real-time across 0.5–2× ramps).
	let speedWindows = $state<SpeedWindow[]>([]);
	/** Last local analysis — feeds the cue-sheet waveform (AI-001 anchors). */
	let lastAnalysis = $state<MemeClipAnalysis | null>(null);
	let analysisWindows = $state<Float32Array>(new Float32Array(0));
	/** Grab the stage media's audio as mono PCM for analysis (no cloud, no
	 *  detectors — the DSP always runs local per AI-003's boundary). */
	async function stageMonoPcm(): Promise<MonoPcm | null> {
		return file ? sourceMonoPcm(file) : null;
	}

	async function cueTrackMonoPcm(): Promise<MonoPcm | null> {
		return cueTrackMonoPcmModule(sfxCues, libraryDecodeSound);
	}

	/** Generate the three editable timelines — video memes analyze their own
	 *  (trimmed) audio; image/GIF memes analyze the cue track they will ship. */
	async function buildSuggestions(): Promise<void> {
		if (suggestBusy) return;
		if (mediaKind !== 'video' && !sfxCues.length) {
			toasts.info(
				'Add at least one sound cue first — suggestions follow the audio your meme ships'
			);
			return;
		}
		suggestBusy = true;
		try {
			let mono: { pcm: Float32Array; sampleRate: number } | null;
			let span: Float32Array;
			if (mediaKind === 'video') {
				mono = await stageMonoPcm();
				if (!mono) {
					toasts.error('Could not read audio from this clip — suggestions need sound');
					return;
				}
				// Trim the analysis window to the export timeline so suggested cue
				// times land inside what actually gets exported.
				const startSample = Math.floor((trimStartSec || 0) * mono.sampleRate);
				const endSample = Math.min(
					mono.pcm.length,
					Math.floor((trimEndSec ?? meta?.duration ?? 0) * mono.sampleRate)
				);
				span = endSample > startSample ? mono.pcm.subarray(startSample, endSample) : mono.pcm;
			} else {
				// Image / GIF: the rendered cue mix IS the timeline the viewer hears.
				mono = await cueTrackMonoPcm();
				if (!mono) {
					toasts.error('Could not render the cue track — suggestions need sound');
					return;
				}
				span = mono.pcm;
			}
			const built = await buildSuggestionAudio(span, mono.sampleRate);
			lastAnalysis = built.analysis;
			analysisWindows = built.windows;
			suggestionGroups = built.groups;
			smartMatches = built.smart;
			toasts.info('3 timelines ready — pick a vibe, everything stays editable', 4000);
		} finally {
			suggestBusy = false;
		}
	}
	/** Apply one suggestion: overlays + cues replace the current timeline and
	 *  the AI-004 provenance flag flips on automatically (it WAS AI-assisted). */
	function applySuggestion(group: MemeSuggestion) {
		if (!group.overlays.length && !group.sfxCues.length && !group.zooms.length) {
			toasts.info('That vibe found nothing to add for this clip');
			return;
		}
		overlays = group.overlays.map((o) => ({ ...o }));
		sfxCues = group.sfxCues.map((c) => ({ ...c }));
		zoomWindows = normalizeZoomWindows(group.zooms);
		// Fresh timeline start for fx/speed too (suggestions don't emit them yet).
		fxWindows = [];
		speedWindows = [];
		selectedId = overlays[0]?.id ?? null;
		timingId = null;
		aiAssisted = true; // AI-004: the creator applied AI suggestions
		popovers.close();
		toasts.success(
			`“${group.intensity}” applied — ${group.overlays.length} captions · ${group.sfxCues.length} cues${
				zoomWindows.length ? ` · ${zoomWindows.length} zooms` : ''
			}`
		);
	}

	/** Apply one AI Smart Template resolution: every timed track lands like
	 *  a studio template (merged under caps), AI-provenance flips on. */
	function applySmartMatch(match: SmartResolution) {
		if (busy) return;
		const total =
			match.overlays.length +
			match.sfxCues.length +
			match.zoomWindows.length +
			match.fxWindows.length +
			match.speedWindows.length +
			match.imageLayers.length;
		if (!total) {
			toasts.info('That template found no trigger support in this clip');
			return;
		}
		if (match.overlays.length) overlays = [...overlays, ...match.overlays.map((o) => ({ ...o }))];
		if (match.sfxCues.length) {
			const room = Math.max(0, 16 - sfxCues.length);
			const take = match.sfxCues.slice(0, room);
			if (take.length) sfxCues = [...sfxCues, ...take];
		}
		if (match.zoomWindows.length)
			zoomWindows = normalizeZoomWindows([...zoomWindows, ...match.zoomWindows]);
		if (match.fxWindows.length) fxWindows = normalizeFxWindows([...fxWindows, ...match.fxWindows]);
		if (match.speedWindows.length)
			speedWindows = normalizeSpeedWindows([...speedWindows, ...match.speedWindows]);
		if (match.imageLayers.length) {
			const room = Math.max(0, MAX_IMAGE_OVERLAYS - imageLayers.length);
			const take = match.imageLayers.slice(0, room);
			if (take.length) {
				imageLayers = [...imageLayers, ...take];
				for (const l of take) void cacheLayerBitmap(l.src);
			}
		}
		selectedId = match.overlays[0]?.id ?? selectedId;
		aiAssisted = true; // AI-004: applied a smart-template resolution
		popovers.close();
		toasts.success(
			`Smart template applied — ${match.overlays.length} captions · ${match.zoomWindows.length} zooms · ${match.imageLayers.length} stickers`
		);
	}
	/** Natural (untrimmed) play length of a cue's sound, seconds — synth
	 *  recipes have fixed lengths; custom sounds carry theirs in the library. */
	function cueNaturalSec(cue: Pick<MemeSfxCue, 'sfx' | 'soundId' | 'durationMs'>): number {
		if (cue.sfx === CUSTOM_SOUND_KEY) {
			return soundLibrary.list.find((s) => s.id === cue.soundId)?.durationSec ?? 0;
		}
		return sfxDurations[cue.sfx] ?? 0.5;
	}
	/** Effective play length: the natural sound capped by the cue's cut. */
	function cueLengthSec(cue: Pick<MemeSfxCue, 'sfx' | 'soundId' | 'durationMs'>): number {
		const capSec = cue.durationMs ? cue.durationMs / 1000 : Infinity;
		return Math.max(0.05, Math.min(cueNaturalSec(cue), capSec));
	}
	/** Timeline sound blocks: label + effective play length (natural length
	 *  rides along so the trim handle knows how far it can grow back). */
	function cueMeta(cue: MemeSfxCue): {
		label: string;
		durationSec: number;
		naturalSec?: number;
	} | null {
		if (cue.sfx === CUSTOM_SOUND_KEY) {
			const sound = soundLibrary.list.find((s) => s.id === cue.soundId);
			return sound
				? { label: sound.label, durationSec: cueLengthSec(cue), naturalSec: sound.durationSec }
				: null;
		}
		const naturalSec = sfxDurations[cue.sfx] ?? 0.5;
		return { label: sfxLabels[cue.sfx], durationSec: cueLengthSec(cue), naturalSec };
	}

	// ---- custom sound library (device / mic one-shots) -----------------------
	// Browser audio plumbing lives in the soundIO store (SRP: the studio keeps
	// cue state + UX, the store owns AudioContext / MediaRecorder lifecycles).
	// NOTE: read reactive fields via `soundIO.x` — destructuring would snapshot.
	let soundFileInput = $state<HTMLInputElement | null>(null);

	/** Audition a library sound immediately (store owns the AudioContext).
	 *  `limitSec` honors a cue's play-length cut so previews match exports. */
	async function previewSound(
		sound: LibrarySound,
		limitSec?: number,
		offsetSec?: number,
		gain?: number
	) {
		stopSfxPreview();
		await soundIO.preview(sound, limitSec, offsetSec ?? 0, gain ?? 1);
	}

	/** Measure a candidate audio blob by decoding it. */

	// ---- shared sounds (NIP-78 §17.1 + §17.2 ingestion rules) ------------------
	// Relay + upload + ingestion logic lives in sharedSoundsStore; the studio
	// keeps menu ids and template bindings only (reactive reads via the store).
	const sharedSounds = $derived(sharedSoundsStore.list);
	/** GIF URL sourcing: paste a direct image/gif link next to the picker. */
	let gifUrl = $state('');
	let gifUrlBusy = $state(false);
	async function importGifFromUrl() {
		const url = gifUrl.trim();
		if (!url || gifUrlBusy) return;
		gifUrlBusy = true;
		stageLoadLabel = 'that link';
		stageLoadPercent = 0;
		try {
			const res = await fetchSourceFile(url, {
				noProxy: true,
				label: 'gif',
				maxBytes: { image: 50 * 1024 * 1024, video: MAX_MEDIA_BYTES },
				onProgress: (percent) => (stageLoadPercent = percent)
			});
			if (!res.ok || !res.file) throw new Error(res.error);
			await acceptFile(res.file, {
				keepRemix: true,
				keepLayout: keepLayoutOnSwap
			});
			showSwapUrlForm = false;
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not load that media URL');
		} finally {
			gifUrlBusy = false;
			stageLoadPercent = 0;
		}
	}

	/** GIF library pick inside the editor: swap the base media, keep the queue + look. */
	async function swapGifFromLib(gif: GifChoice) {
		popovers.close();
		await loadGifFromUrl(gif.url, gif.title ?? 'GIF', keepLayoutOnSwap);
	}

	// ---- more ways to start (user request 2026-08-23): GIF library · blank canvas
	// ---- batch queue (mass production): multi-picked GIFs wait in line; each
	// posted meme advances to the next source. Caption once per GIF, publish N times.
	let gifPickerMenuId = `meme-giflib-${Math.random().toString(36).slice(2, 8)}`;
	let swapGifMenuId = `meme-swapgif-${Math.random().toString(36).slice(2, 8)}`;
	let startLibMenuId = `meme-lib-start-${Math.random().toString(36).slice(2, 8)}`;
	let swapLibMenuId = `meme-lib-swap-${Math.random().toString(36).slice(2, 8)}`;
	let showSwapUrlForm = $state(false);
	/** Keep captions/layers/cues when swapping base media (user toggle, #1). */
	let keepLayoutOnSwap = $state(false);
	let blankMenuId = `meme-blank-${Math.random().toString(36).slice(2, 8)}`;
	let showGifUrlForm = $state(false);
	let gifStageBusy = $state(false);
	/** Byte-level progress for base-media loads (URL paste / GIF pick /
	 *  library open). 0 = connecting or unknown content-length. */
	let stageLoadLabel = $state('');
	let stageLoadPercent = $state(0);
	/** Batch queue (mass production) — the store owns list mechanics (ids,
	 *  captions, the staging pointer); staging side-effects live here. */
	const batch = new MemeBatchQueue();
	let queueInput = $state<HTMLInputElement | null>(null);

	/** Multi-pick local videos/pictures into the batch queue (first one stages
	 *  immediately when the stage is empty). */
	function onQueueInput(e: Event): void {
		const input = e.currentTarget as HTMLInputElement;
		const picked = [...(input.files ?? [])].filter(
			(f) => f.type.startsWith('video/') || f.type.startsWith('image/')
		);
		input.value = '';
		if (!picked.length) return;
		if (!file) {
			const [first, ...rest] = picked;
			batch.appendFiles(rest);
			if (rest.length) toasts.info(`${rest.length} more queued — each post loads the next`);
			if (first) void acceptFile(first, { keepRemix: true });
			return;
		}
		batch.appendFiles(picked);
		toasts.info(`${picked.length} queued — each post loads the next`);
	}

	/** Fetch a GIF URL into the stage File (shared by single pick, multi-pick and queue advance). */
	async function loadGifFromUrl(url: string, label = 'GIF', keepLayout = false): Promise<boolean> {
		if (gifStageBusy) return false;
		gifStageBusy = true;
		stageLoadLabel = label || 'that GIF';
		stageLoadPercent = 0;
		try {
			const res = await fetchSourceFile(url, {
				label,
				maxBytes: MAX_SOURCE_BYTES,
				onProgress: (percent) => (stageLoadPercent = percent)
			});
			if (!res.ok || !res.file) throw new Error(res.error ?? `Could not load that ${label}`);
			await acceptFile(res.file, { keepRemix: true, keepLayout });
			mediaLibrary.remember(res.url ?? url, label, res.file.type || 'image/gif');
			return true;
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : `Could not load that ${label}`);
			return false;
		} finally {
			gifStageBusy = false;
			stageLoadPercent = 0;
		}
	}

	/** Library open: any recent source (image OR video) as the base media.
	 *  CORS-hostile hosts route through the image proxy fallback. */
	async function loadSourceFromUrl(url: string, label = ''): Promise<void> {
		if (gifStageBusy) return;
		gifStageBusy = true;
		popovers.close();
		stageLoadLabel = label || 'that source';
		stageLoadPercent = 0;
		try {
			const res = await fetchSourceFile(url, {
				label,
				maxBytes: MAX_SOURCE_BYTES,
				onProgress: (percent) => (stageLoadPercent = percent)
			});
			if (!res.ok || !res.file) throw new Error(res.error ?? 'Could not open that source');
			await acceptFile(res.file, {
				keepRemix: true,
				keepLayout: keepLayoutOnSwap
			});
			mediaLibrary.remember(res.url ?? url, label, res.file.type);
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not open that source');
		} finally {
			gifStageBusy = false;
			stageLoadPercent = 0;
		}
	}

	/** Giphy single pick → stage. */
	async function pickGifForStage(gif: GifChoice) {
		popovers.close();
		if (gifStageBusy) return;
		await loadGifFromUrl(gif.url, gif.title ?? 'GIF');
	}

	/** Giphy multi-pick: keep any in-progress meme, queue everything after the first free slot. */
	async function pickGifsForStage(gifs: GifChoice[]) {
		popovers.close();
		const [first, ...rest] = gifs;
		if (!first) return;
		batch.appendUrls(rest.map((g) => ({ url: g.url, label: g.title ?? 'GIF' })));
		if (file) {
			if (rest.length)
				toasts.info(
					`${rest.length} GIF${rest.length === 1 ? '' : 's'} queued — each post loads the next`
				);
			return;
		}
		await pickGifForStage(first);
	}

	/** Stage the next queued GIF after a publish (returns false when the queue is empty). */
	async function stageNextQueued(): Promise<boolean> {
		const next = batch.take();
		if (!next) return false;
		// This item's caption (if any) becomes the post text — per-item, so each meme
		// in the batch can carry its own words instead of inheriting the previous one's.
		if (typeof next.caption === 'string') caption = next.caption;
		// Local files (queued videos/pictures) stage directly; URL items fetch.
		if (next.file) {
			await acceptFile(next.file, { keepRemix: true, keepLayout: keepLayoutOnSwap });
			return !!file; // false when the pick was rejected (type/size)
		}
		return loadGifFromUrl(next.url, next.label);
	}

	/** Blank 9:16 canvas — caption-first memes that start from nothing. */
	function startBlank(color: string) {
		popovers.close();
		void applyBackgroundColor(color);
	}

	/** Active background color when the base IS a blank canvas (swatch
	 *  highlight in the Artboard card; unknown after a draft restore). */
	let blankBg = $state<string | null>(null);

	/** Solid-color background: swap the base media to a blank canvas (at the
	 *  artboard's size) in the chosen color — captions, image layers and sound
	 *  cues survive via keepLayout. Powers the start-panel swatches AND the
	 *  Artboard card's background row. */
	async function applyBackgroundColor(color: string) {
		if (busy || gifStageBusy) return;
		gifStageBusy = true;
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
			await acceptFile(new File([blob], `blank-${Date.now()}.png`, { type: 'image/png' }), {
				keepRemix: true,
				keepLayout: true
			});
			blankBg = color;
		} catch {
			toasts.error('Could not set that background color');
		} finally {
			gifStageBusy = false;
		}
	}

	// ---- "Look" color presets (user request 2026-08-23) -----------------------
	let lookMenuId = `meme-look-${Math.random().toString(36).slice(2, 8)}`;
	let lookId = $state<MemeLookId>('none');
	/** Strength of the selected look (0–1). The chain is scaled toward no-op,
	 *  so preview and export stay one string apart. */
	let lookIntensity = $state(1);
	/** Background music: one library sound under the cue sheet, for the whole
	 *  export. Null id = no bed. */
	let musicSoundId = $state<string | null>(null);
	let musicGain = $state(DEFAULT_BED_GAIN);
	let musicLoop = $state(true);
	/** The bed shape the export mix wants (null when unset). */
	const musicBed = $derived<MusicBedSettings | null>(
		musicSoundId ? { soundId: musicSoundId, gain: musicGain, loop: musicLoop } : null
	);

	/** Manual brightness/contrast/saturation fix-up, applied after the grade. */
	let adjust = $state<MemeAdjust>({ ...DEFAULT_ADJUST });
	const lookCss = $derived(composeMediaFilter(memeLookCssAt(lookId, lookIntensity), adjust));
	const looksAvailable = $derived(canvasFiltersSupported());

	// ---- frame-FX track (Meme Pack V1 Layer 2) ----------------------------------
	let fxMenuId = `meme-fx-${Math.random().toString(36).slice(2, 8)}`;
	let speedMenuId = `meme-speed-${Math.random().toString(36).slice(2, 8)}`;
	let zoomMenuId = `meme-zoom-${Math.random().toString(36).slice(2, 8)}`;
	/** Add a speed window at the playhead (default 800ms — a readable beat of
	 *  slow-mo or speed-up; the creator tunes ranges later per-row). */
	function addSpeedWindow(rate: number, atMs: number) {
		if (speedWindows.length >= MAX_SPEED_WINDOWS) {
			toasts.error(`Speed ramps cap out at ${MAX_SPEED_WINDOWS} windows`);
			return;
		}
		// Default 800ms span, but never past the clip's end — a ramp that
		// overruns the export window would normalize away.
		const endMs = Math.min(atMs + 800, Math.round(timelineDurationSec * 1000));
		speedWindows = normalizeSpeedWindows([...speedWindows, { startMs: atMs, endMs, rate }]);
	}
	function removeSpeedWindow(index: number) {
		speedWindows = speedWindows.filter((_, i) => i !== index);
	}
	function patchSpeedRate(index: number, rate: number) {
		const rows = [...speedWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, rate };
		speedWindows = normalizeSpeedWindows(rows);
	}
	/** Add an fx window starting at the playhead (default 600ms — a punchy
	 *  hit; the creator tunes ranges later per-row). */
	function addFxWindow(fx: FrameFxId, atMs: number) {
		if (fxWindows.length >= MAX_FX_WINDOWS) {
			toasts.error(`FX cap out at ${MAX_FX_WINDOWS} windows`);
			return;
		}
		fxWindows = normalizeFxWindows([
			...fxWindows,
			{ fx, startMs: atMs, endMs: atMs + 600, intensity: 0.7 }
		]);
	}
	function removeFxWindow(index: number) {
		fxWindows = fxWindows.filter((_, i) => i !== index);
	}
	function patchFxIntensity(index: number, intensity: number) {
		const rows = [...fxWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, intensity };
		fxWindows = rows;
	}

	// ---- zoom punches (remix wire `z`) ------------------------------------------
	/** Punch-in zoom window at the playhead (default 1.5s at 2×, centered). */
	function addZoomWindow() {
		if (!timelineActive) return;
		if (zoomWindows.length >= MAX_ZOOM_WINDOWS) {
			toasts.error(`Zoom punches cap out at ${MAX_ZOOM_WINDOWS}`);
			return;
		}
		const atMs = stageMediaMs();
		const endMs = Math.min(
			atMs + 1500,
			Math.max(atMs + 200, Math.round(timelineDurationSec * 1000))
		);
		zoomWindows = normalizeZoomWindows([
			...zoomWindows,
			{ startMs: atMs, endMs, factor: 2, cx: 0.5, cy: 0.5 }
		]);
	}
	function removeZoomWindow(index: number) {
		zoomWindows = zoomWindows.filter((_, i) => i !== index);
	}
	function patchZoomFactor(index: number, factor: number) {
		const rows = [...zoomWindows];
		const row = rows[index];
		if (row) rows[index] = { ...row, factor };
		zoomWindows = normalizeZoomWindows(rows);
	}

	function addCustomCue(sound: LibrarySound) {
		if (sfxCues.length >= 16) {
			toasts.error('Sound cues cap out at 16');
			return;
		}
		const cue = normalizeSfxCue({
			sfx: CUSTOM_SOUND_KEY,
			soundId: sound.id,
			atMs: performanceClockMs(),
			gain: 1
		});
		if (cue) {
			sfxCues = [...sfxCues, cue];
			selectedCueId = cue.id;
			selectedId = null;
			selectedLayerId = null;
			selectedDrawingGroupId = null;
			selectedBaseTrack = false;
		}
	}

	function removeSoundFromLibrary(id: string) {
		void soundLibrary.remove(id).then(() => {
			sfxCues = soundLibrary.pruneOrphanCues(sfxCues);
		});
	}

	// ---- overlays ------------------------------------------------------------
	let overlays = $state<MemeTextOverlay[]>([]);
	let selectedId = $state<string | null>(null);
	let selectedCueId = $state<string | null>(null);
	// ---- Draw & Record MVP (DRW-1) -------------------------------------------
	let drawingGroups = $state<DrawingGroup[]>([]);
	let drawActive = $state(false);

	/**
	 * Desktop tool rail: one contextual panel at a time (null = the tool grid).
	 * Standard editor IA — the rail never stacks every picker at once.
	 */
	type ToolId =
		| 'templates'
		| 'drafts'
		| 'stickers'
		| 'image'
		| 'buddy'
		| 'look'
		| 'fx'
		| 'zoom'
		| 'speed'
		| 'draw'
		| 'ai';
	let activeTool = $state<ToolId | null>(null);
	const toolTitle = $derived(
		activeTool === 'templates'
			? 'Templates'
			: activeTool === 'drafts'
				? 'Drafts'
				: activeTool === 'stickers'
					? 'Stickers & emoji'
					: activeTool === 'image'
						? 'Image layers'
						: activeTool === 'buddy'
							? 'Bitz Buddy'
							: activeTool === 'look'
								? 'Looks'
								: activeTool === 'fx'
									? 'Effects'
									: activeTool === 'zoom'
										? 'Zoom punches'
										: activeTool === 'speed'
											? 'Speed ramps'
											: activeTool === 'draw'
												? 'Draw'
												: activeTool === 'ai'
													? 'Studio AI'
													: ''
	);
	function openTool(tool: ToolId) {
		popovers.close();
		activeTool = tool;
	}

	/** Compact project summary for the assistant (no media bytes, no keys). */
	function aiContext(): string {
		const lines = [
			`media: ${mediaKind ?? 'none'}`,
			`duration: ${timelineDurationSec.toFixed(1)}s`,
			`artboard: ${artboardId}`,
			`look: ${lookId}`,
			`trim: ${trimStartSec.toFixed(1)}s-${(trimEndSec ?? timelineDurationSec).toFixed(1)}s`,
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

	// ---- Studio AI host (P2/P3) -------------------------------------------------
	/** Captions from an unapplied proposal — ghost-rendered, never exported. */
	let aiPreviewOverlays = $state<MemeTextOverlay[]>([]);

	/** Stable-ish fingerprint so a proposal dies if the project moves. */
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
			durationSec: timelineDurationSec,
			artboard: artboardId,
			look: `${lookIntensity === 1 ? lookId : `${lookId}@${Math.round(lookIntensity * 100)}%`}${isNeutralAdjust(adjust) ? '' : ` (adjust ${Math.round(adjust.brightness * 100)}/${Math.round(adjust.contrast * 100)}/${Math.round(adjust.saturation * 100)})`}`,
			trim: { startSec: trimStartSec, endSec: trimEndSec ?? timelineDurationSec },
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
			templates: TEMPLATES.map((template) => ({
				id: template.id,
				label: template.label,
				slots: template.overlays().length
			})),
			captionLimit: MAX_OVERLAYS,
			post: {
				caption,
				hashtags: hashtagsOf(caption),
				limit: POST_CAPTION_LIMIT
			},
			hash: aiHash([
				mediaKind,
				Math.round(timelineDurationSec * 10),
				trimStartSec,
				trimEndSec,
				lookId,
				playbackRate,
				captions,
				zoomWindows.length,
				sfxCues.length,
				// A clip edit changes what the export is — stale proposals must die.
				expertTimeline ? videoClips.map((clip) => [clip.startSec, clip.endSec]) : null
			])
		};
	}

	/** Apply one approved batch as a single undoable history step. */
	function applyAiBatch(batch: StudioProposalBatch): { ok: true } | { ok: false; reason: string } {
		let changed = false;
		let firstNewId: string | null = null;
		let staleCaption = false;

		for (const change of batch.changes) {
			if (change.op === 'add-captions') {
				const room = Math.max(0, MAX_OVERLAYS - overlays.length);
				const take = change.captions.slice(0, room).map((overlay) => ({
					...overlay,
					id: crypto.randomUUID()
				}));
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
				// The creator may have kept typing while the card was open — do not
				// overwrite newer text with the proposal's pre-caption.
				if (caption.trim() !== change.base.trim()) {
					staleCaption = true;
					continue;
				}
				if (caption === change.text) continue;
				caption = change.text;
				changed = true;
			} else if (change.op === 'trim') {
				const duration = timelineDurationSec;
				const start = Math.max(0, Math.min(change.startSec, Math.max(0, duration - 0.5)));
				const end = Math.max(start + 0.5, Math.min(change.endSec, duration));
				trimStartSec = start;
				trimEndSec = end;
				// Expert mode exports the clip list, not the trim window — collapse it
				// to the single approved window so the edit isn't silently ignored.
				if (expertTimeline && videoClips.length > 0) {
					const merged = makeVideoClip(start, end);
					if (merged) {
						videoClips = [merged];
						selectedClipId = merged.id;
					}
				}
				if (change.playbackRate) {
					playbackRate = Math.min(3, Math.max(0.25, change.playbackRate));
				}
				clampPlayheadToTrimWindow();
				changed = true;
			} else if (change.op === 'look') {
				lookId = change.lookId;
				lookIntensity = 1;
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
			return {
				ok: false,
				reason: staleCaption
					? 'The post caption changed since this suggestion was made.'
					: 'There was nothing to change.'
			};
		}

		if (firstNewId) {
			selectedId = firstNewId;
			timingId = null;
		}
		// Provenance (AI-004): the creator accepted a machine-assisted edit.
		aiAssisted = true;
		// Dismissing/retyping the caption is the undo for a draft-only batch —
		// project history deliberately excludes the publish draft.
		const projectEdit = batch.changes.some((change) => change.op !== 'post-caption');
		toasts.success(`${batch.title}${projectEdit ? ' — undo with ⌘Z' : ''}`, 3500);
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

	/** Base64 for transport (no data: prefix) — chunked to avoid arg limits. */
	function aiBase64(bytes: Uint8Array): string {
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}

	/** Small JPEG of the current frame — only called with the media scope on. */
	async function aiCaptureFrame(maxSide = 512): Promise<string | null> {
		let bitmap: ImageBitmap | null = null;
		try {
			if (mediaKind === 'video' && stageVideo) {
				const blob = await grabVideoFrame(stageVideo, currentSourceSec());
				bitmap = await createImageBitmap(blob);
			} else if (file) {
				bitmap = await createImageBitmap(file);
			}
			if (!bitmap) return null;
			const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			const ctx = canvas.getContext('2d');
			if (!ctx) return null;
			ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			return canvas.toDataURL('image/jpeg', 0.72);
		} catch {
			return null;
		} finally {
			bitmap?.close();
		}
	}

	/** Mono WAV clip of the source audio — only called with the audio scope on. */
	async function aiExtractAudio(): Promise<StudioAudioClip | null> {
		if (!file) return null;
		let ctx: AudioContext | null = null;
		try {
			ctx = new AudioContext();
			const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
			if (!buffer.length) return null;
			const channels: Float32Array[] = [];
			for (let c = 0; c < buffer.numberOfChannels; c += 1) {
				channels.push(buffer.getChannelData(c).slice());
			}
			const mono = trimTo(monoMix(channels), buffer.sampleRate, MAX_VIDEO_SOUND_SECONDS);
			const wav = encodeWav(mono, buffer.sampleRate);
			return {
				base64: aiBase64(wav),
				mimeType: 'audio/wav',
				fileName: 'studio-clip.wav',
				durationSec: mono.length / buffer.sampleRate
			};
		} catch {
			return null;
		} finally {
			void ctx?.close().catch(() => undefined);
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

	let drawingTool = $state<DrawingTool>('pen');
	let drawingColor = $state('#ffffff');
	let drawingRecentColors = $state<string[]>([]);
	let drawingWidth = $state(0.012);
	let drawingOpacity = $state(1);
	let drawingPressureEnabled = $state(true);
	let drawWithFinger = $state(true);
	let drawingSmoothing = $state<DrawingSmoothing>('off');
	let drawingUndo = $state<DrawingGroup[][]>([]);
	let drawingRedo = $state<DrawingGroup[][]>([]);
	let selectedDrawingGroupId = $state<string | null>(null);
	const selectedDrawingGroup = $derived(
		drawingGroups.find((group) => group.id === selectedDrawingGroupId) ?? drawingGroups[0] ?? null
	);
	const selectedDrawingStroke = $derived(selectedDrawingGroup?.strokes[0] ?? null);
	function drawingId(): string {
		return typeof crypto !== 'undefined' && 'randomUUID' in crypto
			? crypto.randomUUID()
			: `drawing-${Date.now().toString(36)}`;
	}
	function snapshotDrawings() {
		// `$state` arrays are Svelte proxies, which `structuredClone` deliberately
		// rejects. Normalizing also gives undo/redo the same safe caps as drafts.
		drawingUndo = [...drawingUndo.slice(-24), normalizeDrawingGroups(drawingGroups)];
		drawingRedo = [];
	}
	function copyDrawings(): DrawingGroup[] {
		return normalizeDrawingGroups(drawingGroups);
	}
	function rememberDrawingColor(color: string) {
		const normalized = color.toLowerCase();
		if (!DRAWING_COLOR.test(normalized)) return;
		drawingRecentColors = [
			normalized,
			...drawingRecentColors.filter((item) => item !== normalized)
		].slice(0, 8);
		try {
			localStorage.setItem(DRAWING_RECENT_COLORS_KEY, JSON.stringify(drawingRecentColors));
		} catch {
			/* private mode — colors remain available for this session */
		}
	}
	function selectDrawingColor(color: string) {
		drawingColor = color;
		rememberDrawingColor(color);
	}
	function setSelectedDrawingColor(color: string) {
		const stroke = selectedDrawingStroke;
		if (!stroke) return;
		rememberDrawingColor(color);
		patchSelectedDrawingStyle({ color, width: stroke.width, opacity: stroke.opacity });
	}
	function addDrawingStroke(stroke: DrawingStroke) {
		if (drawingGroups.length >= MAX_DRAWING_GROUPS) {
			toasts.warning(`You can add up to ${MAX_DRAWING_GROUPS} drawing layers`);
			return;
		}
		snapshotDrawings();
		const atMs = performanceClockMs();
		const group: DrawingGroup = {
			id: drawingId(),
			label: `Drawing ${drawingGroups.length + 1}`,
			playback: 'replay',
			startMs: atMs,
			visibleFromMs: 0,
			strokes: [stroke]
		};
		drawingGroups = [...drawingGroups, group];
		selectedDrawingGroupId = group.id;
		selectedCueId = null;
		selectedId = null;
		selectedLayerId = null;
		selectedBaseTrack = false;
	}
	function undoDrawing() {
		const previous = drawingUndo[drawingUndo.length - 1];
		if (!previous) return;
		drawingRedo = [...drawingRedo, copyDrawings()];
		drawingGroups = previous;
		drawingUndo = drawingUndo.slice(0, -1);
	}
	function redoDrawing() {
		const next = drawingRedo[drawingRedo.length - 1];
		if (!next) return;
		drawingUndo = [...drawingUndo, copyDrawings()];
		drawingGroups = next;
		drawingRedo = drawingRedo.slice(0, -1);
	}
	function clearDrawings() {
		if (!drawingGroups.length) return;
		snapshotDrawings();
		drawingGroups = [];
		selectedDrawingGroupId = null;
	}
	function setDrawingPlayback(playback: DrawingGroup['playback']) {
		const group = selectedDrawingGroup;
		if (!group || group.playback === playback) return;
		snapshotDrawings();
		drawingGroups = drawingGroups.map((item) =>
			item.id === group.id ? { ...item, playback } : item
		);
	}
	function patchSelectedDrawingStyle(patch: Pick<DrawingStroke, 'color' | 'width' | 'opacity'>) {
		const group = selectedDrawingGroup;
		if (!group) return;
		snapshotDrawings();
		drawingGroups = drawingGroups.map((item) =>
			item.id === group.id
				? { ...item, strokes: item.strokes.map((stroke) => ({ ...stroke, ...patch })) }
				: item
		);
	}
	function patchDrawingGroup(id: string, patch: Partial<DrawingGroup>) {
		drawingGroups = drawingGroups.map((group) =>
			group.id === id ? { ...group, ...patch } : group
		);
	}
	/** Inspector edits are discrete operations, unlike a timeline drag. Keep them
	 * reversible without creating one undo step for every pointer-move event. */
	function commitDrawingGroupPatch(id: string, patch: Partial<DrawingGroup>) {
		const group = drawingGroups.find((item) => item.id === id);
		if (
			!group ||
			!Object.entries(patch).some(([key, value]) => group[key as keyof DrawingGroup] !== value)
		)
			return;
		snapshotDrawings();
		patchDrawingGroup(id, patch);
	}
	function beginDrawingTimelineEdit(id: string) {
		if (drawingGroups.some((group) => group.id === id)) snapshotDrawings();
	}
	function setDrawingVisibleFrom(seconds: number) {
		const group = selectedDrawingGroup;
		if (!group || !Number.isFinite(seconds)) return;
		const ms = Math.round(Math.max(0, Math.min(seconds, timelineDurationSec || seconds)) * 1000);
		commitDrawingGroupPatch(group.id, {
			startMs: ms,
			visibleFromMs: ms,
			...(group.visibleUntilMs !== undefined && group.visibleUntilMs < ms
				? { visibleUntilMs: ms }
				: {})
		});
	}
	function setDrawingVisibleUntil(seconds: number | null) {
		const group = selectedDrawingGroup;
		if (!group) return;
		if (seconds === null || !Number.isFinite(seconds)) {
			commitDrawingGroupPatch(group.id, { visibleUntilMs: undefined });
			return;
		}
		const ms = Math.round(
			Math.max(group.visibleFromMs, Math.min(seconds, timelineDurationSec || seconds)) * 1000
		);
		commitDrawingGroupPatch(group.id, { visibleUntilMs: ms });
	}
	function placeDrawingAtPlayhead() {
		setDrawingVisibleFrom(stageMediaMs() / 1000);
	}
	function removeDrawingGroup(id: string) {
		snapshotDrawings();
		const remaining = drawingGroups.filter((group) => group.id !== id);
		drawingGroups = remaining;
		selectedDrawingGroupId = remaining[0]?.id ?? null;
	}
	function moveDrawingGroup(id: string, direction: -1 | 1) {
		const index = drawingGroups.findIndex((group) => group.id === id);
		const nextIndex = index + direction;
		if (index < 0 || nextIndex < 0 || nextIndex >= drawingGroups.length) return;
		snapshotDrawings();
		const next = [...drawingGroups];
		[next[index]!, next[nextIndex]!] = [next[nextIndex]!, next[index]!];
		drawingGroups = next;
	}
	function splitDrawingAtPlayhead() {
		const group = selectedDrawingGroup;
		const atMs = stageMediaMs();
		if (!group) return;
		const endMs =
			group.visibleUntilMs ?? Math.round((meta?.duration ?? timelineDurationSec) * 1000);
		if (atMs <= group.visibleFromMs || atMs >= endMs) {
			toasts.info('Move the playhead inside the drawing clip to split it');
			return;
		}
		snapshotDrawings();
		const first: DrawingGroup = {
			...group,
			id: drawingId(),
			label: `${group.label} A`,
			// End one millisecond before the second window so translucent marker
			// strokes never double-paint at the split boundary.
			visibleUntilMs: atMs - 1
		};
		const second: DrawingGroup = {
			...group,
			id: drawingId(),
			label: `${group.label} B`,
			visibleFromMs: atMs,
			...(group.visibleUntilMs === undefined ? { visibleUntilMs: undefined } : {})
		};
		const index = drawingGroups.findIndex((item) => item.id === group.id);
		drawingGroups = [
			...drawingGroups.slice(0, index),
			first,
			second,
			...drawingGroups.slice(index + 1)
		];
		selectedDrawingGroupId = second.id;
	}
	/** Playhead for timed video overlays on the WYSIWYG stage. */
	let stageSeconds = $state(0);

	// ---- stage zoom (canvas size) --------------------------------------------
	/** View zoom for the WYSIWYG stage — 1 = fit (old behavior). Bigger steps
	 *  grow the canvas for detail work; overlay coords are normalized to the
	 *  stage box so zoom never disturbs them. Persisted per device. */
	let stageZoom = $state(1);

	function setStageZoom(next: number) {
		stageZoom = next;
		try {
			localStorage.setItem(STAGE_ZOOM_KEY, String(next));
		} catch {
			/* private mode — zoom just won't persist */
		}
	}

	function zoomStage(dir: 1 | -1) {
		const idx = STAGE_ZOOM_STEPS.findIndex((z) => Math.abs(z - stageZoom) < 0.001);
		const nextIdx = Math.min(STAGE_ZOOM_STEPS.length - 1, Math.max(0, (idx < 0 ? 2 : idx) + dir));
		setStageZoom(STAGE_ZOOM_STEPS[nextIdx]!);
	}

	// ---- artboard (output canvas size) ----------------------------------------
	/** The export canvas the stage previews: `source` keeps the loaded media's
	 *  own frame (the old behavior — now mirrored by the stage aspect so the
	 *  preview finally matches the export for EVERY media shape); the presets
	 *  cover-fit the media (a 16:9 clip on 9:16 crops to fill — mobile-first).
	 *  Overlay coordinates are normalized, so they land identically on any
	 *  artboard. Persisted per device. */
	let artboardId = $state<ArtboardId>('source');
	let customArtboard = $state({ width: 1080, height: 1920 });

	function setArtboard(next: ArtboardId) {
		artboardId = next;
		try {
			localStorage.setItem(ARTBOARD_KEY, next);
		} catch {
			/* private mode — the choice just won't persist */
		}
	}

	function setCustomArtboard(width: number, height: number) {
		customArtboard = { width, height };
		setArtboard('custom');
	}

	/** The media's natural frame (whatever is loaded), for `source`. `meta`
	 *  carries image dims too (onImageLoad) so framing reacts to loads. */
	const sourceFrame = $derived.by(() => {
		if (mediaKind && meta?.width && meta?.height) {
			return { width: meta.width, height: meta.height };
		}
		if (gif?.width && gif?.height) return { width: gif.width, height: gif.height };
		if (stageImg?.naturalWidth && stageImg?.naturalHeight) {
			return { width: stageImg.naturalWidth, height: stageImg.naturalHeight };
		}
		return null;
	});

	/** Export canvas dims — artboard preset or the source's own (capped). */
	const renderTarget = $derived.by(() => {
		if (artboardId === 'custom') return customArtboard;
		const ab = ARTBOARDS.find((a) => a.id === artboardId);
		if (ab && ab.w > 0) return { width: ab.w, height: ab.h };
		if (sourceFrame) return targetSize(sourceFrame);
		return { width: 1080, height: 1920 };
	});

	/** Stage aspect-ratio CSS — the preview mirrors the export canvas exactly. */
	const stageAspect = $derived.by(() => {
		if (artboardId === 'custom') return `${customArtboard.width} / ${customArtboard.height}`;
		if (artboardId === 'source' && sourceFrame) {
			return `${sourceFrame.width} / ${sourceFrame.height}`;
		}
		const ab = ARTBOARDS.find((a) => a.id === artboardId) ?? ARTBOARDS[0]!;
		return ab.w > 0 ? `${ab.w} / ${ab.h}` : '9 / 16';
	});

	// ---- crop guides (what a feed / square re-frame keeps) ---------------------
	/** Toggle for the stage overlay; preview-only, never exported. */
	let showCropGuides = $state(false);
	/** The artboard's aspect as a number (the CSS string is for `aspect-ratio`). */
	const stageAspectRatio = $derived.by(() => {
		const [w, h] = stageAspect.split('/').map((part) => Number(part.trim()));
		return w && h && w > 0 && h > 0 ? w / h : 9 / 16;
	});
	/** The 4:5 feed window, and how many captions fall outside it. */
	const feedCrop = $derived(
		cropRectFor(stageAspectRatio, 1, CROP_GUIDES.find((g) => g.id === 'feed')?.aspect ?? 0.8)
	);
	const captionsOutsideFeed = $derived(captionsOutsideCrop(overlays, feedCrop));

	/** Flip the guides and remember it — you leave them on while working a batch. */
	function toggleCropGuides(): void {
		showCropGuides = !showCropGuides;
		try {
			localStorage.setItem(CROP_GUIDES_KEY, showCropGuides ? '1' : '0');
		} catch {
			/* prefs are best-effort */
		}
	}
	const cropGuides = $derived(
		CROP_GUIDES.map((guide) => ({
			...cropRectFor(stageAspectRatio, 1, guide.aspect),
			id: guide.id,
			label: guide.label
		}))
	);

	// ---- crop & zoom (base-media framing) --------------------------------------
	/** Zoom ≥1 multiplies the cover fit; pan −1…1 travels the overflow per
	 *  axis. Layers/captions stay fixed to the artboard — only the media
	 *  moves. Mirrors render.ts coverRect exactly (the preview computes the
	 *  SAME rect in CSS, so the crop you see is the crop you export). */
	let mediaZoom = $state(1);
	let mediaPanX = $state(0);
	let mediaPanY = $state(0);
	const mediaTransform = $derived({ scale: mediaZoom, x: mediaPanX, y: mediaPanY });
	/** Live zoom-window transform at the current playhead (undefined = no
	 *  active window). Composed with the manual framing so a creator's crop
	 *  survives — the stage shows the exact rect every export path paints. */
	const activeZoomTransform = $derived(zoomTransformAt(zoomWindows, stageMediaMs()));
	const previewMediaTransform = $derived(
		composeZoomWithFraming(mediaTransform, activeZoomTransform)
	);
	/** Live frame-FX mirror at the playhead — CSS approximation of the exact
	 *  canvas painters (the GIF canvas stage runs the REAL painters in its
	 *  paint loop, so that path is exact by construction). */
	const previewFx = $derived(fxPreviewStyle(fxWindows, stageMediaMs()));

	/** Combined media-box filter: look preset + any active frame fx. */
	const previewMediaFilterCss = $derived(
		[lookCss !== 'none' ? lookCss : '', previewFx.mediaFilter ?? ''].filter(Boolean).join(' ') ||
			'none'
	);
	/** Zoom/fx composite transform for the media box (both are percentage
	 *  based; fx shake scales pair with the zoom framing). */
	const previewMediaBoxCss = $derived(previewFx.mediaTransform ?? '');

	/** Reset the manual framing (crop/zoom) — fresh eyes. */
	function resetFraming() {
		mediaZoom = 1;
		mediaPanX = 0;
		mediaPanY = 0;
	}

	/** The media's exact preview box (percent of the stage) — the same math
	 *  coverRect applies at export, expressed as CSS. */
	const mediaFrame = $derived.by(() => {
		const frame = sourceFrame;
		if (!frame) return null;
		// Percentages are relative to the stage, but the cover calculation itself
		// must use the real artboard ratio. Using a fixed square here made a
		// landscape remix look horizontally cropped in its source/16:9 preview,
		// even though the exporter correctly rendered the whole artboard.
		const rect = coverRect(
			frame.width,
			frame.height,
			renderTarget.width,
			renderTarget.height,
			previewMediaTransform
		);
		return {
			// A CSS percentage is relative to its own axis. Normalizing all four
			// values against 1000 (the old square reference) stretches/crops one
			// axis whenever the artboard is not square — exactly the black right
			// strip in the Remix preview.
			left: ((rect.x / renderTarget.width) * 100).toFixed(3),
			top: ((rect.y / renderTarget.height) * 100).toFixed(3),
			width: ((rect.w / renderTarget.width) * 100).toFixed(3),
			height: ((rect.h / renderTarget.height) * 100).toFixed(3)
		};
	});

	/** Same ratio as a number (w/h) — feeds the full-page stage width calc. */
	const stageRatio = $derived.by(() => {
		if (artboardId === 'custom' && customArtboard.height > 0) {
			return customArtboard.width / customArtboard.height;
		}
		if (artboardId === 'source' && sourceFrame && sourceFrame.height > 0) {
			return sourceFrame.width / sourceFrame.height;
		}
		const ab = ARTBOARDS.find((a) => a.id === artboardId) ?? ARTBOARDS[0]!;
		return ab.w > 0 ? ab.w / ab.h : 9 / 16;
	});

	// ---- preview transport + timeline ---------------------------------------
	/** Preview play state for the stage clock (video element clocks itself). */
	let previewPlaying = $state(false);
	/** Expert mode upgrades the base video from one trim window to an ordered
	 * sequence of non-destructive source clips. */
	let expertTimeline = $state(false);
	let videoClips = $state<VideoClip[]>([]);
	let selectedClipId = $state<string | null>(null);
	/** The base strip is selectable even before Expert mode, so its trim
	 * handles have the same clear selected state as captions and layers. */
	let selectedBaseTrack = $state(false);
	// ---- preview sound: source audio + live cue firing -----------------------
	/** Sound toggle for the preview: unmutes the stage video AND fires every
	 *  cue the playhead crosses — the timeline sounds like the export. */
	let previewSoundOn = $state(false);
	/** Carry the clip's own audio into video exports (video bases). Off = the
	 *  export keeps only the sound cues' mix. */
	let includeSourceAudio = $state(true);
	/** Source-video fader for the Expert audio mix. Cue gains live on each cue. */
	let sourceAudioGain = $state(1);
	/** Last playhead the cue scheduler saw (ms) — crossing windows only fire
	 *  on small forward deltas, so scrubs/seeks/media swaps never blip. */
	let lastCueFireMs = 0;
	/** Collapsed pinned transport bar (full layout) — hand the viewport to the stage. */
	let timelineCollapsed = $state(false);

	function togglePreviewSound() {
		previewSoundOn = !previewSoundOn;
		if (stageVideo) stageVideo.muted = !previewSoundOn;
	}

	/** Keep the stage video's mute state glued to the toggle (covers mounts,
	 *  media swaps and the muted-by-default autoplay attribute). */
	$effect(() => {
		if (stageVideo) {
			stageVideo.muted = !previewSoundOn;
			stageVideo.volume = sourceAudioGain;
		}
	});

	/** Live cue firing: while previewing with sound on, each cue the playhead
	 *  crosses plays immediately — synth recipes render on the fly, custom
	 *  sounds come from the decoded library. A cue parked at 0 fires once when
	 *  playback starts (the export mix includes t=0 too). */
	$effect(() => {
		void previewPlaying; // re-check on transport changes
		const cur = stageMediaMs();
		if (!previewSoundOn) {
			lastCueFireMs = cur; // stay current so toggling on never back-fires
			return;
		}
		const prev = lastCueFireMs;
		lastCueFireMs = cur;
		const videoPlaying = mediaKind === 'video' && !!stageVideo && !stageVideo.paused;
		if (!(previewPlaying || videoPlaying)) return;
		const delta = cur - prev;
		if (delta <= 0 || delta > 600) return; // scrub/seek/loop-wrap guard
		for (const cue of sfxCues) {
			const crossed = cue.atMs > prev && cue.atMs <= cur;
			const startsNow = cue.atMs === 0 && prev === 0 && cur > 0;
			if (!crossed && !startsNow) continue;
			if (cue.sfx === CUSTOM_SOUND_KEY) {
				const sound = soundLibrary.list.find((s) => s.id === cue.soundId);
				if (sound)
					void previewSound(
						sound,
						cue.durationMs ? cue.durationMs / 1000 : undefined,
						(cue.offsetMs ?? 0) / 1000,
						cue.gain ?? 1
					);
			} else {
				previewSfx(cue.sfx, cue.durationMs, cue.offsetMs, cue.gain ?? 1);
			}
		}
	});

	// ---- pinned export length (user request: “set 3s, 5s, 10s…”) --------------
	/** Chosen export length for GIF and sound-cue meme bases (null = auto:
	 *  the GIF's own duration / the cue track). Shorter trims; longer loops a
	 *  GIF to fill (the base painter modulo-repeats) or pads a cue meme with
	 *  silence.  This must be declared before the derived timeline values that
	 *  read it: otherwise TypeScript rejects the editor bundle before Remix can
	 *  open it. */
	let pinnedLengthSec = $state<number | null>(null);

	/** Total timeline length the playhead scrubs over, per media kind. A pinned
	 * Length is the project clock for GIF and image+sound projects as well as
	 * export — selecting 10s must produce a 10s ruler, not the raw cue length. */
	const timelineDurationSec = $derived(
		mediaKind === 'video'
			? expertTimeline && videoClips.length
				? clipsDuration(videoClips)
				: (meta?.duration ?? 0)
			: mediaKind === 'image'
				? gif
					? (pinnedLengthSec ?? gif.duration)
					: (pinnedLengthSec ?? (sfxCues.length ? cueTrackDurationSec(sfxCues, cueLengthSec) : 0))
				: 0
	);
	/** True when the timeline has a real clock (video trim duration, GIF, or
	 *  sound-on-static) — static memes without cues have nothing to scrub. */
	const timelineActive = $derived(
		mediaKind === 'video' ? (meta?.duration ?? 0) > 0 : timelineDurationSec > 0
	);

	function togglePreview() {
		if (mediaKind === 'video') {
			const video = stageVideo;
			if (!video) return;
			if (video.paused) {
				// Native `loop` only knows the whole source. Start playback at the
				// active trim window so transport and the 5s/10s ruler agree.
				const end = trimEndSec ?? meta?.duration ?? 0;
				if (!expertTimeline && (video.currentTime < trimStartSec || video.currentTime >= end)) {
					video.currentTime = trimStartSec;
				}
				void video.play();
			} else video.pause();
			// `onplay` / `onpause` on the element below update previewPlaying once
			// the browser has actually changed state.
			return;
		}
		previewPlaying = !previewPlaying;
	}

	/** Scrub the stage clock: video seeks the element; gif/static set the
	 *  playhead the paint loop / overlay visibility derives from. */
	function scrubPreview(sec: number) {
		const clamped = Math.max(0, Math.min(sec, timelineDurationSec || 0));
		if (mediaKind === 'video' && stageVideo) {
			// Hold the frame under the pointer. Leaving the looping video running
			// made its native clock immediately fight a mouse drag of the playhead.
			stageVideo.pause();
			const mapped = expertTimeline ? sourceTimeAt(videoClips, clamped) : null;
			if (mapped) selectedClipId = videoClips[mapped.clipIndex]?.id ?? null;
			stageVideo.currentTime = mapped?.sourceSec ?? clamped;
			stageSeconds = clamped;
		} else {
			// Same contract as the video branch: a running GIF clock immediately
			// overwrites the scrubbed playhead, so freeze it and hold the frame
			// under the pointer. Play resumes from here via the transport.
			if (gif) previewPlaying = false;
			previewSeconds = clamped;
			stageSeconds = clamped;
		}
	}

	/** Scrubbed playhead for gif/static previews (the paint loop chases it). */
	let previewSeconds = $state(0);

	/** Playhead as a SOURCE timestamp. Expert mode's clock is export time, but
	 *  poster grabs and frame inserts read the raw video — mixing the two grabbed
	 *  the wrong frame (off by the trim offset / deleted clips). */
	function currentSourceSec(): number {
		if (mediaKind !== 'video') return stageSeconds;
		if (expertTimeline && videoClips.length) {
			return sourceTimeAt(videoClips, stageSeconds)?.sourceSec ?? stageVideo?.currentTime ?? 0;
		}
		return stageVideo?.currentTime ?? stageSeconds;
	}

	/** FX transform → CSS (live preview mirrors the canvas renderer). */
	function overlayFxStyle(overlay: MemeTextOverlay): string {
		// Dead clock (static image, no cues): entrances render SETTLED — a pop
		// sticker at t=0 is scale-0, which made stickers invisible on image
		// memes ("the system thinks it's a video"). The export path agrees
		// (paintAll with no atMs = untransformed).
		const fx = timelineActive ? fxTransformAt(overlay, stageMediaMs()) : null;
		const parts: string[] = [];
		if (fx) {
			const w = stageBox?.clientWidth ?? 0;
			const h = stageBox?.clientHeight ?? 0;
			if (fx.dx || fx.dy)
				parts.push(`translate(${(fx.dx * w).toFixed(2)}px, ${(fx.dy * h).toFixed(2)}px)`);
			if (fx.scale !== 1) parts.push(`scale(${fx.scale.toFixed(3)})`);
		}
		// Static rotation and the fx spin share one rotate() about the block
		// centre — the same anchor paintOverlay rotates around.
		const deg = (overlay.rotation ?? 0) + (fx ? (fx.rotate * 180) / Math.PI : 0);
		if (deg) parts.push(`rotate(${deg.toFixed(1)}deg)`);
		if (overlay.flipH) parts.push('scaleX(-1)');
		if (overlay.flipV) parts.push('scaleY(-1)');
		const transform = parts.length ? `transform:${parts.join(' ')};` : '';
		const opacity = fx && fx.alpha < 1 ? `opacity:${fx.alpha.toFixed(3)};` : '';
		return transform + opacity;
	}

	// ---- trim + speed (video sources; export-time window, preview plays it) --
	let trimStartSec = $state(0);
	let trimEndSec = $state<number | null>(null); // null = through the end
	let playbackRate = $state(1);
	/** Trim window in export seconds (media time − trimStart). */
	const trimDuration = $derived(
		mediaKind === 'video' && meta?.duration
			? Math.max(0, (trimEndSec ?? meta.duration) - trimStartSec)
			: 0
	);
	/** Preview + export duration after speed — the number creators care about. */
	const exportDurationSec = $derived(trimDuration / (playbackRate || 1));
	/** Expert clip sequence the recorder must replay (null = single trim window).
	 *  Split/delete/reorder only means something if export replays the list. */
	const exportClipWindows = $derived(
		expertTimeline && mediaKind === 'video' && videoClips.length > 0
			? clipExportWindows(videoClips, meta?.duration ?? 0)
			: null
	);
	/** Export length with speed ramps integrated: the trim span — or the whole
	 *  clip sequence — mapped through the window curve, then the base rate.
	 *  Drives the cue-mix length so audio and pixels share one timeline
	 *  (see speed-track.ts / video-clips.ts). */
	const mediaSpanExportSec = $derived(
		exportClipWindows
			? clipsExportDurationSec(videoClips, speedWindows, playbackRate)
			: mediaMsToExportMs(speedWindows, trimDuration * 1000) / 1000 / (playbackRate || 1)
	);
	/** Determines NIP-71 kind selection only; rendering is never capped here. */
	const publicVideoDurationSec = $derived(
		mediaKind === 'video'
			? speedWindows.length || exportClipWindows
				? mediaSpanExportSec
				: exportDurationSec
			: mediaKind === 'image' && sfxCues.length
				? (pinnedLengthSec ?? cueTrackDurationSec(sfxCues, cueLengthSec))
				: 0
	);

	// Speed ramps in preview: while the stage video plays, drive its rate
	// through the window curve every frame (mirrors renderVideoMeme, so the
	// WYSIWYG stage shows the exact export timing). Paused scrubs keep the
	// frame — the rate only affects playback, never position.
	$effect(() => {
		const video = stageVideo;
		const windows = speedWindows;
		if (!video || mediaKind !== 'video' || !windows.length) return;
		let raf = 0;
		const apply = () => {
			const next = rateAt(windows, video.currentTime * 1000) * (playbackRate || 1);
			const clamped = Math.min(2, Math.max(0.5, next));
			if (Math.abs(video.playbackRate - clamped) > 0.001) video.playbackRate = clamped;
			raf = requestAnimationFrame(apply);
		};
		raf = requestAnimationFrame(apply);
		return () => {
			cancelAnimationFrame(raf);
			// Restore the creator's base rate on teardown (windows cleared /
			// media swapped) so a paused scrub doesn't inherit a ramp rate.
			if (stageVideo) stageVideo.playbackRate = playbackRate || 1;
		};
	});

	/** The base media as the timeline's first row: the video's trim window
	 *  (draggable) or the GIF loop with its pinned-length badge. Static images
	 *  have no clock row — their cue track already renders. */
	const baseTrack = $derived(
		mediaKind === 'video' && meta?.duration
			? {
					label: 'Video',
					startSec: trimStartSec,
					endSec: trimEndSec ?? meta.duration,
					draggable: true
				}
			: gif
				? {
						label: 'GIF',
						startSec: 0,
						endSec: pinnedLengthSec ?? gif.duration,
						badge:
							(pinnedLengthSec ?? gif.duration) > gif.duration + 0.05
								? `loops ×${Math.ceil((pinnedLengthSec ?? gif.duration) / gif.duration)}`
								: undefined
					}
				: null
	);

	/** The normal video editor works on the selected export window, not the
	 * whole source. Keep source timestamps in project state, but project them
	 * into a zero-based timeline so choosing “5s” immediately becomes a 5s
	 * ruler/playhead. Expert mode owns its own concatenated timeline. */
	const usesTrimmedTimeline = $derived(mediaKind === 'video' && !expertTimeline);
	const editorTimelineDurationSec = $derived(
		usesTrimmedTimeline ? trimDuration : timelineDurationSec
	);
	const editorTimelineSeconds = $derived(
		usesTrimmedTimeline
			? Math.max(0, Math.min(trimDuration, stageSeconds - trimStartSec))
			: stageSeconds
	);
	/** A Length change may make the current source-time playhead invalid. Keep
	 * the video element and the zero-based timeline ruler on the same window. */
	function clampPlayheadToTrimWindow(): void {
		if (mediaKind !== 'video') return;
		const end = trimEndSec ?? meta?.duration ?? 0;
		if (!end) return;
		const next = Math.max(
			trimStartSec,
			Math.min(stageSeconds, Math.max(trimStartSec, end - 0.001))
		);
		if (Math.abs(next - stageSeconds) < 0.0005) return;
		stageSeconds = next;
		previewSeconds = next;
		if (stageVideo) stageVideo.currentTime = next;
	}
	const timelineBaseTrack = $derived(
		!baseTrack || expertTimeline
			? null
			: usesTrimmedTimeline
				? { ...baseTrack, startSec: 0, endSec: trimDuration }
				: baseTrack
	);

	/** Map a media-time window onto the ruler's clock. Trim mode subtracts the
	 *  trim origin; expert mode maps through the clip sequence (the ruler is
	 *  export time), so a caption recorded at source 3s sits where that second
	 *  actually plays — not at 3s on a reordered/trimmed sequence. */
	function projectTimedItem<T extends { startMs?: number; endMs?: number }>(item: T): T | null {
		if (usesTrimmedTimeline) {
			const sourceDurationMs = (meta?.duration ?? 0) * 1000;
			const offsetMs = trimStartSec * 1000;
			const windowMs = trimDuration * 1000;
			const start = Math.max(0, (item.startMs ?? 0) - offsetMs);
			const end = Math.min(windowMs, (item.endMs ?? sourceDurationMs) - offsetMs);
			return end > start ? { ...item, startMs: Math.round(start), endMs: Math.round(end) } : null;
		}
		if (expertTimeline && videoClips.length) {
			return projectMediaWindowThroughClips(item, videoClips, (meta?.duration ?? 0) * 1000);
		}
		return item;
	}
	const timelineOverlays = $derived.by(() =>
		overlays.map(projectTimedItem).filter((item): item is MemeTextOverlay => item !== null)
	);
	const timelineLayers = $derived.by(() =>
		imageLayers.map(projectTimedItem).filter((item): item is MemeImageOverlay => item !== null)
	);
	const timelineDrawings = $derived.by(() => {
		if (expertTimeline && videoClips.length) {
			// The ruler is export time; drawings are media-timed like the rest.
			return drawingGroups.flatMap((group) => {
				const window = projectMediaWindowThroughClips(
					{
						startMs: group.visibleFromMs,
						endMs: group.visibleUntilMs ?? (meta?.duration ?? 0) * 1000
					},
					videoClips,
					(meta?.duration ?? 0) * 1000
				);
				if (!window || window.startMs === undefined || window.endMs === undefined) return [];
				// Stroke replay start maps through the clips; a start inside a cut
				// falls back to where the drawing first becomes visible.
				const replay = clipExportSec(videoClips, [], 1, Math.max(0, group.startMs) / 1000);
				return [
					{
						...group,
						startMs: Math.round((replay ?? window.startMs / 1000) * 1000),
						visibleFromMs: window.startMs,
						visibleUntilMs: window.endMs
					}
				];
			});
		}
		if (!usesTrimmedTimeline) return drawingGroups;
		const offsetMs = trimStartSec * 1000;
		const windowMs = trimDuration * 1000;
		return drawingGroups.flatMap((group) => {
			const endMs = group.visibleUntilMs ?? (meta?.duration ?? 0) * 1000;
			const visibleFromMs = Math.max(0, group.visibleFromMs - offsetMs);
			const visibleUntilMs = Math.min(windowMs, endMs - offsetMs);
			if (visibleUntilMs <= visibleFromMs) return [];
			return [
				{
					...group,
					startMs: Math.max(0, group.startMs - offsetMs),
					visibleFromMs: Math.round(visibleFromMs),
					visibleUntilMs: Math.round(visibleUntilMs)
				}
			];
		});
	});
	const timelineCues = $derived.by(() => {
		if (usesTrimmedTimeline) {
			return sfxCues
				.filter(
					(cue) =>
						cue.atMs >= trimStartSec * 1000 &&
						cue.atMs <= (trimEndSec ?? meta?.duration ?? 0) * 1000
				)
				.map((cue) => ({ ...cue, atMs: Math.round(cue.atMs - trimStartSec * 1000) }));
		}
		if (expertTimeline && videoClips.length) return retimeCuesToClips(sfxCues, videoClips);
		return sfxCues.filter((cue) => cue.atMs <= timelineDurationSec * 1000);
	});
	/** Inverse of `projectTimedItem`: a bar dragged on the ruler is in ruler
	 *  time, the stored window is media time. In expert mode the ruler is the
	 *  concatenated clips, so map back through them (a cut second clamps to the
	 *  nearest played second, like `timelineTimeAt` does for the playhead). */
	function timelineToMediaMs(ms: number): number {
		if (usesTrimmedTimeline) return ms + Math.round(trimStartSec * 1000);
		if (expertTimeline && videoClips.length) {
			return Math.round((sourceTimeAt(videoClips, ms / 1000)?.sourceSec ?? ms / 1000) * 1000);
		}
		return ms;
	}
	function patchFromTimeline(patch: { startMs?: number; endMs?: number }) {
		return {
			...(patch.startMs !== undefined ? { startMs: timelineToMediaMs(patch.startMs) } : {}),
			...(patch.endMs !== undefined ? { endMs: timelineToMediaMs(patch.endMs) } : {})
		};
	}
	function scrubTimeline(sec: number) {
		scrubPreview(usesTrimmedTimeline ? sec + trimStartSec : sec);
	}

	/** Trim origin frozen at base-row pointerdown. The projected ruler restarts
	 *  at the live trim start, so mapping each drag sample against the *live*
	 *  origin re-added the previous delta and the window ran away (~3× too far
	 *  for a 100px drag). Freeze it for the whole gesture. */
	let baseDragStartSec = 0;
	function beginBaseDrag(): void {
		baseDragStartSec = trimStartSec;
	}
	function patchTimelineBase(patch: { startMs?: number; endMs?: number }) {
		if (!usesTrimmedTimeline) {
			patchBaseWindow(patch);
			return;
		}
		const offsetMs = Math.round(baseDragStartSec * 1000);
		patchBaseWindow({
			...(patch.startMs !== undefined ? { startMs: patch.startMs + offsetMs } : {}),
			...(patch.endMs !== undefined ? { endMs: patch.endMs + offsetMs } : {})
		});
	}

	/** Timeline drag on the base video row = the trim window (same grammar as
	 *  the Trim & speed card: move slides, edges resize, 0.1s floor). */
	function patchBaseWindow(patch: { startMs?: number; endMs?: number }): void {
		const dur = meta?.duration ?? 0;
		if (mediaKind !== 'video' || !dur) return;
		const start = patch.startMs !== undefined ? patch.startMs / 1000 : trimStartSec;
		let end = patch.endMs !== undefined ? patch.endMs / 1000 : (trimEndSec ?? dur);
		// end == dur renders as "through the end" (null) so later duration
		// metadata changes don't leave a stale hard mark.
		if (Math.abs(end - dur) < 0.05) end = dur;
		if (end - start < 0.1) return; // dragging into itself — ignore
		trimStartSec = Math.max(0, Math.min(start, dur - 0.1));
		trimEndSec = end >= dur - 0.001 ? null : Math.min(end, dur);
		// Trimming past the playhead used to leave the stage on a frame outside
		// the window while the timeline clamped its readout to 0 — seek instead.
		clampPlayheadToTrimWindow();
	}

	/** Keep one side of the base video at the red playhead. Outside expert mode
	 *  video export uses a contiguous trim window, so this is a true
	 *  non-destructive cut; in expert mode the clip sequence is what exports,
	 *  so the cut drops the clips on the far side instead of moving a window
	 *  the recorder no longer reads. */
	function cutVideoAtPlayhead(keep: 'before' | 'after'): void {
		const duration = meta?.duration ?? 0;
		if (mediaKind !== 'video' || !duration) {
			toasts.info('Move the playhead inside the video window before cutting');
			return;
		}
		if (expertTimeline && videoClips.length) {
			const total = clipsDuration(videoClips);
			const at = Math.max(0, Math.min(stageSeconds, total));
			if (at <= 0.1 || at >= total - 0.1) {
				toasts.info('Move the playhead inside the video window before cutting');
				return;
			}
			const next = splitClipAt(videoClips, at);
			const mapped = sourceTimeAt(next, at);
			if (next === videoClips || !mapped) {
				toasts.info('Move the playhead inside a video clip to cut it');
				return;
			}
			// `mapped.clipIndex` is the first half of the split: keep it (and
			// everything before) for 'before', drop it for 'after'.
			videoClips =
				keep === 'before' ? next.slice(0, mapped.clipIndex + 1) : next.slice(mapped.clipIndex + 1);
			selectedClipId = videoClips[0]?.id ?? null;
			stageSeconds = Math.min(at, clipsDuration(videoClips));
			toasts.success(`Kept the ${keep === 'before' ? 'start' : 'end'} of the video`);
			return;
		}
		const at = Math.max(0, Math.min(stageSeconds, duration));
		const start = trimStartSec;
		const end = trimEndSec ?? duration;
		if (at <= start + 0.1 || at >= end - 0.1) {
			toasts.info('Move the playhead inside the video window before cutting');
			return;
		}
		if (keep === 'before') trimEndSec = at;
		else trimStartSec = at;
		toasts.success(`Kept the ${keep === 'before' ? 'start' : 'end'} of the video`);
	}

	function enableExpertTimeline(): void {
		const duration = meta?.duration ?? 0;
		if (mediaKind !== 'video' || !duration) return;
		if (!videoClips.length) {
			const clip = makeVideoClip(trimStartSec, trimEndSec ?? duration);
			if (clip) {
				videoClips = [clip];
				selectedClipId = clip.id;
			}
		}
		expertTimeline = true;
	}

	/**
	 * Collapse the expert cut list back into ONE trim window (first start → last
	 * end). Expert mode used to be a one-way door: the only way out was starting
	 * over. Deleted inner ranges come back, so this is explicit and undoable.
	 */
	function exitExpertTimeline(): void {
		if (!expertTimeline) return;
		const starts = videoClips.map((clip) => clip.startSec);
		const ends = videoClips.map((clip) => clip.endSec);
		if (starts.length) trimStartSec = Math.min(...starts);
		if (ends.length) trimEndSec = Math.max(...ends);
		videoClips = [];
		selectedClipId = null;
		expertTimeline = false;
		clampPlayheadToTrimWindow();
		toasts.info('Simple timeline — one trim window · ⌘Z restores the clip list');
	}

	/**
	 * Tool panels (FX, speed) need a clock. Video gets the expert timeline;
	 * a static meme gets a 5s length so timing controls stop being a dead end.
	 */
	function activateTimeline(): void {
		if (mediaKind === 'video') {
			enableExpertTimeline();
			return;
		}
		if (!timelineActive) pinnedLengthSec = 5;
	}

	function splitVideoClipAtPlayhead(): void {
		const wasExpert = expertTimeline;
		if (!wasExpert) enableExpertTimeline();
		// Before Expert mode the playhead is source time; after it, it is the
		// concatenated clip timeline. Convert exactly once for the first split.
		const timelineSec = wasExpert ? stageSeconds : stageSeconds - trimStartSec;
		const next = splitClipAt(videoClips, timelineSec);
		if (next === videoClips) {
			toasts.info('Move the playhead inside a video clip to split it');
			return;
		}
		videoClips = next;
		const mapped = sourceTimeAt(videoClips, timelineSec);
		selectedClipId = mapped ? (videoClips[mapped.clipIndex]?.id ?? null) : null;
		stageSeconds = Math.max(0, timelineSec);
		toasts.success('Video clip split at playhead');
	}

	function removeSelectedVideoClip(): void {
		if (!selectedClipId || videoClips.length <= 1) {
			toasts.info('Keep at least one video clip in the sequence');
			return;
		}
		videoClips = removeClip(videoClips, selectedClipId);
		selectedClipId = videoClips[0]?.id ?? null;
		scrubPreview(Math.min(stageSeconds, clipsDuration(videoClips)));
	}

	/** Split the selected caption or image layer into two independent windows at
	 * the playhead. The clone keeps the same visual settings and can then be
	 * moved, resized, or edited separately. */
	function splitSelectedAtPlayhead(): void {
		if (!timelineActive) return;
		const atMs = stageMediaMs();
		const endMs = Math.round(timelineDurationSec * 1000);
		if (selectedId) {
			const original = overlays.find((item) => item.id === selectedId);
			const start = original?.startMs ?? 0;
			const end = original?.endMs ?? endMs;
			if (!original || atMs <= start + 100 || atMs >= end - 100) {
				toasts.info('Put the playhead inside the selected caption to split it');
				return;
			}
			const { id: _id, ...copy } = original;
			void _id; // destructure-drop the old id — makeOverlay mints a fresh one
			const right = makeOverlay({ ...copy, startMs: atMs, endMs: end });
			overlays = overlays.flatMap((item) =>
				item.id === original.id ? [{ ...item, endMs: atMs }, right] : [item]
			);
			selectedId = right.id;
			toasts.success('Caption split at playhead');
			return;
		}
		if (selectedLayerId) {
			const original = imageLayers.find((item) => item.id === selectedLayerId);
			const start = original?.startMs ?? 0;
			const end = original?.endMs ?? endMs;
			if (!original || atMs <= start + 100 || atMs >= end - 100) {
				toasts.info('Put the playhead inside the selected image layer to split it');
				return;
			}
			const fresh = makeImageOverlay(original.src, original.aspect, { index: layerSeq++ });
			if (!fresh) return;
			const right = { ...original, id: fresh.id, startMs: atMs, endMs: end };
			imageLayers = imageLayers.flatMap((item) =>
				item.id === original.id ? [{ ...item, endMs: atMs }, right] : [item]
			);
			selectedLayerId = right.id;
			toasts.success('Image layer split at playhead');
			return;
		}
		toasts.info('Select a caption or image layer, then split it at the playhead');
	}

	/** Set the export window's LENGTH (user request: “set time 5s, 10s, 30s…”),
	 *  keeping the current start mark and the source's remaining time. */
	function setTrimLength(sec: number | null): void {
		// null arrives from the GIF variant's "Full" chip — the video window has
		// no such control, so treat it as a no-op guard rather than a reset.
		if (sec === null) return;
		const dur = meta?.duration ?? 0;
		if (!Number.isFinite(sec) || sec <= 0 || !dur) return;
		const avail = Math.max(0, dur - trimStartSec);
		const capped = Math.min(sec, avail);
		trimEndSec = trimStartSec + capped;
		clampPlayheadToTrimWindow();
		toasts.info(`Timeline length set to ${formatDuration(capped)}`);
		if (sec > avail) {
			toasts.info(`Only ${formatDuration(avail)} left after the start mark — window capped`);
		}
	}

	// ---- video frame strip (poster frame + scrubbing) ------------------------
	/** Poster frame data URL — picked on the strip, rides the publish imeta. */
	let posterDataUrl = $state<string | null>(null);
	let posterUploadedUrl = $state<string | null>(null);
	let posterBlob = $state<Blob | null>(null);
	/** Scrub position for the frame strip's playhead (media seconds). */
	/** Poster frame source seconds — pinned when the creator picks one. */
	let posterAtSec = $state<number | null>(null);
	/** Frame-strip thumbnails (data URLs) — rebuilt when a video loads. */
	let frameThumbs = $state<string[]>([]);
	const stripFrames = $derived(mediaKind === 'video' && !!meta?.duration);

	// ---- compose ---------------------------------------------------------------
	let caption = $state('');
	// Tracked @mentions from the public-description composer — rewritten to
	// nostr:npub entities at publish (same as the feed Composer).
	let captionMentions = $state<TrackedMention[]>([]);
	let sensitive = $state(false);
	// NIP-31 alt text (screen readers). The burned-in captions are pixels, so
	// this is the only description assistive tech receives. Empty = publish the
	// live suggestion (derived below) instead of nothing.
	let altText = $state('');
	/**
	 * Live NIP-31 description draft. Quotes the burned-in captions (they are
	 * pixels — a screen reader cannot read them) plus the exported length for a
	 * video, so even an untouched publish ships a real description.
	 */
	const altSuggestion = $derived(
		suggestAltText({
			caption,
			lines: overlays.map((overlay) => overlay.text),
			mediaKind,
			durationSec: publicVideoDurationSec,
			motion: mediaKind === 'image' && (exportSettings.stillMotion !== 'none' || sfxCues.length > 0)
		})
	);
	// Remix rights (S-013, §17.3): advisory license stamped on every bitz
	// publish. Default CC-BY — derivatives allowed with credit.
	let license = $state<RemixLicense>('CC-BY-4.0');
	// AI-004: when the creator used AI suggestions (timelines, layouts…), an
	// `['ai', 'bitz-suggested']` tag rides the publish so downstream clients
	// can badge provenance. Manual toggle — we never guess.
	let aiAssisted = $state(false);
	let destinations = $state<Destination[]>(['bitz']);
	let publishDetailsOpen = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let confirmDiscard = $state(false);
	// ---- format-first start (user request: “select type meme”) --------------------
	/** Which meme format the creator picked — filters the media chooser so the
	 *  file dialog opens pre-scoped (image / GIF / video). `all` = unfiltered. */
	let pickFormat = $state<'all' | MemeMediaFormat>('all');
	/** Pick media pre-scoped to a format: filters the chooser, then opens it. */
	async function pickMediaAs(format: MemeMediaFormat) {
		pickFormat = format;
		await tick(); // let the accept attribute update before the dialog opens
		fileInput?.click();
	}
	/** Tracks which overlay's timing row is expanded. */
	let timingId = $state<string | null>(null);
	/** Open motion-fx popover for this caption (video memes). */
	let fxId = $state<string | null>(null);
	/** Saved-template popover id + inline save-name input. */
	let showTemplateSave = $state(false);
	let templateName = $state('');
	/** A saved template becomes the starting layout for the next chosen media. */
	let preserveLayoutOnNextMedia = $state(false);
	/** Draft-slot popover: named WIP snapshots (save now, resume later). */
	let slotName = $state('');
	let slotBusyId = $state('');
	/** Draft the editor is on — the panel badges it and Save updates it in place. */
	let currentSlotId = $state<string | null>(null);

	// ---- sticker picker (#3) --------------------------------------------------
	// (UI lives in the inline Stickers tool panel — this is the state it drives.)
	let buddyMenuId = `meme-buddy-${Math.random().toString(36).slice(2, 8)}`;
	/** Sticker count this session — feeds the anchor rotation so consecutive
	 *  stickers land on different spots instead of stacking. */
	let stickerSeq = 0;

	function addSticker(emoji: string) {
		if (overlays.length >= 12) {
			toasts.info('Twelve overlays is the meme limit');
			return;
		}
		let sticker = makeSticker(emoji, { index: stickerSeq++ });
		// Entrance fx (pop) starts at the playhead so the sticker visibly lands
		// on timeline sources; loop fx (spin) stays always-visible.
		if (sticker.fx === 'pop' && timelineActive) {
			sticker = { ...sticker, startMs: stageMediaMs() };
		}
		overlays = [...overlays, sticker];
		selectedId = sticker.id;
		timingId = null;
	}

	// ---- image overlays (user request 2026-08-23, rec #1): PNG/GIF/JPEG layers
	// dropped onto the stage as movable + resizable accedns. Sources: local file,
	// direct URL, or the GIF library. `src` is always a remote http(s) URL —
	// bytes go to the media provider first, never into localStorage or the
	// `meme` wire tag.
	let imageLayers = $state<MemeImageOverlay[]>([]);

	// Layer motion clock (layer-motion.ts): one rAF loop while ANY layer has
	// a motion preset, feeding the live phase to the stage. Video bases use
	// the media clock (stageSeconds) so preview matches export timing; static
	// bases get a wall-clock loop so buddy stickers still bounce on image
	// memes. No motions → no loop (zero idle cost).
	let motionTickMs = $state(0);
	$effect(() => {
		if (!imageLayers.some((l) => layerMotionOf(l.motionId) !== 'none')) return;
		if (timelineActive && mediaKind === 'video') {
			// Derived from the media clock — same timeline the export paints.
			const video = stageVideo;
			let raf = 0;
			const tick = () => {
				motionTickMs = Math.round((video?.currentTime ?? 0) * 1000);
				raf = requestAnimationFrame(tick);
			};
			raf = requestAnimationFrame(tick);
			return () => cancelAnimationFrame(raf);
		}
		// Static/GIF base: wall-clock loop from mount — the export paints these
		// with the same wall-clock convention (see render.ts image-meme path).
		let raf = 0;
		const t0 = performance.now();
		const tick = () => {
			motionTickMs = Math.round(performance.now() - t0);
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	});
	let layerSeq = 0;
	/** Every per-src layer resource — decoded bitmaps, render URLs, bytes,
	 *  GIF decoders and export painters (stores/meme-layer-assets.svelte).
	 *  The component owns the layer ROWS; the store owns the bytes they use. */
	const layerAssets = new LayerAssetCache();

	/**
	 * Layers as RENDERED: a background cut-out or eraser mask swaps the asset
	 * key to the processed bitmap (`src#…`) while the layer's real src stays
	 * untouched for drafts/remix. `baseSrc` lets the stage keep showing the
	 * unprocessed bitmap while the new variant is still encoding (no
	 * placeholder flash between brush strokes).
	 */
	type RenderLayer = MemeImageOverlay & { baseSrc?: string };
	const renderImageLayers = $derived.by<RenderLayer[]>(() =>
		imageLayers.map((layer) => {
			const key = layerRenderKey(layer);
			return key === layer.src ? layer : { ...layer, src: key, baseSrc: layer.src };
		})
	);

	/** Keep the processed-bitmap cache warm whenever a layer's edits change.
	 *  Debounced: every brush stroke is a new key, and encoding each
	 *  intermediate mask would allocate a full-size canvas per stroke. */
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

	/** Bitmap decode -> cache; reallocates imageLayers so the layer rows and
	 *  the stage repaint once the bitmap lands (store owns bytes, the
	 *  component owns the rerender). */
	function cacheLayerBitmap(src: string): Promise<boolean> {
		return layerAssets.cacheBitmap(src, () => (imageLayers = [...imageLayers]));
	}
	let layerInput = $state<HTMLInputElement | null>(null);
	let layerBusy = $state(false);
	let imageMenuId = `meme-image-${Math.random().toString(36).slice(2, 8)}`;
	let showLayerUrlForm = $state(false);
	let layerUrl = $state('');
	let layerUrlBusy = $state(false);

	/** CORS-minded byte fetch for URL-sourced layers (cap-checked, null on any

	/** Keep the bytes we already have as the render source for a remote src.

	/** Buddy stickers have no file name — label them from the catalog. */
	function buddyFigureLabel(src: string): string {
		return isBuddySrc(src)
			? `Bitz Buddy ${buddyFigure(src.slice('/bitz-buddy/'.length, -4))?.label ?? 'sticker'}`
			: '';
	}

	/** Add a layer from bytes and/or a remote URL. Rendering always prefers
	 *  the bytes (same-origin blob → export-safe); the media provider re-homes
	 *  them best-effort so drafts and the wire keep plain https srcs. */
	async function addImageLayer(
		source: { url?: string; bytes?: Blob; name?: string; motionId?: string },
		aspectHint?: number,
		opts: { atMs?: number } = {}
	) {
		if (imageLayers.length >= MAX_IMAGE_OVERLAYS) {
			toasts.info(`Image layers max out at ${MAX_IMAGE_OVERLAYS}`);
			return;
		}
		let bytes: Blob | undefined = source.bytes;
		let url = source.url?.trim() ?? '';
		let aspect = aspectHint ?? 1;
		// SVG layers rasterize to PNG ONCE here: SVGs without intrinsic
		// width/height decode as 0×0 (broken preview) and paint NOTHING on the
		// export canvas. Every path after this point is plain-PNG. A failed
		// raster (foreignObject, broken markup) errors out honestly.
		if (bytes && (await looksLikeSvg(bytes))) {
			const png = await rasterizeSvgBlob(bytes);
			if (!png) {
				toasts.error('That SVG could not be converted — try a PNG export from your design tool');
				return;
			}
			bytes = png;
			url = ''; // old URL is stale — the rasterized PNG below gets a fresh home
		}
		// URL-only: pull the bytes once so the canvas never sees a
		// cross-origin image (the "not same origin" export failure).
		if (!bytes && url) bytes = (await fetchLayerBlob(url)) ?? undefined;
		if (bytes) {
			if (bytes.size > MAX_IMAGE_OVERLAY_BYTES) {
				toasts.error('That image is over the 8 MB layer cap');
				return;
			}
			const probe = await probeAspect(bytes);
			aspect = probe ?? aspect;
		}
		// Device files have no canonical URL — they need a remote home to
		// persist in drafts/wire. URL-sourced layers (GIF picker, pasted
		// links, bundled buddy stickers) KEEP their source URL: the bytes we
		// already hold render and export locally, and the published media has
		// the pixels burned in — re-uploading CDN content to the provider
		// would just duplicate it.
		let src = url;
		if (bytes && !src) {
			try {
				const file = new File([bytes], source.name ?? 'layer', {
					type: bytes.type || 'image/png'
				});
				const uploaded = await media.upload(file, undefined, {
					pubkey: me?.pk,
					purpose: 'note'
				});
				src = uploaded.url;
			} catch {
				toasts.error('Layer upload failed — check your connection and try again');
				return;
			}
		}
		if (!layerSrcOk(src)) {
			toasts.error('Image layers need an https URL');
			return;
		}
		const layer = makeImageOverlay(src, aspect, { index: layerSeq++ });
		if (!layer) {
			toasts.error('Could not use that image URL');
			return;
		}
		// Drop-in ambient motion (buddy picker feel; templates may set it too).
		if (source.motionId) layer.motionId = layerMotionOf(source.motionId) || undefined;
		// Timeline insert: window [playhead, playhead+2s] on timed sources;
		// static memes have no clock, so the layer stays always-visible.
		if (opts.atMs !== undefined && timelineActive) {
			layer.startMs = Math.max(0, Math.round(opts.atMs));
			layer.endMs = layer.startMs + 2000;
		}
		imageLayers = [...imageLayers, layer];
		selectedLayerId = layer.id;
		selectedId = null;
		selectedCueId = null;
		selectedBaseTrack = false;
		if (bytes) layerAssets.rememberBytes(layer.src, bytes);
		mediaLibrary.remember(layer.src, source.name ?? buddyFigureLabel(src), bytes?.type);
		const ok = await cacheLayerBitmap(layer.src);
		if (!ok) toasts.warning('Layer added — but the image failed to load (will retry on export)');
		// Animated GIF/WebP layers keep their motion in previews AND exports;
		// static layers just fall through to the bitmap path. Browsers without
		// WebCodecs ImageDecoder (Safari/Firefox) can't — say so up front.
		void layerAssets.cacheGif(layer.src).then((animated) => {
			if (
				!animated &&
				layerAssets.isAnimatedSource(layer.src) &&
				!layerAssets.canDecodeAnimation(layer.src)
			) {
				toasts.info(
					'This animated image plays in the preview but exports as a still on this browser — Chrome or Edge keeps layers moving',
					5000
				);
			}
		});
	}

	/** Read natural aspect without keeping the decoder around. */

	function removeLayer(id: string) {
		const gone = imageLayers.find((l) => l.id === id);
		imageLayers = imageLayers.filter((l) => l.id !== id);
		if (selectedLayerId === id) selectedLayerId = null;
		// Release the per-src assets when no remaining layer references it.
		if (gone && !imageLayers.some((l) => l.src === gone.src)) {
			layerAssets.release(gone.src);
		}
	}

	/** Duplicate a selected image layer as an independently editable copy.
	 * Offset it very slightly so it is immediately discoverable on the stage. */
	function duplicateLayer(id: string) {
		if (imageLayers.length >= MAX_IMAGE_OVERLAYS) {
			toasts.info(`Image layers max out at ${MAX_IMAGE_OVERLAYS}`);
			return;
		}
		const original = imageLayers.find((layer) => layer.id === id);
		if (!original) return;
		const fresh = makeImageOverlay(original.src, original.aspect, { index: layerSeq++ });
		if (!fresh) return;
		const copy: MemeImageOverlay = {
			...original,
			id: fresh.id,
			x: clamp01(original.x + 0.035),
			y: clamp01(original.y + 0.035)
		};
		const index = imageLayers.findIndex((layer) => layer.id === id);
		imageLayers = [...imageLayers.slice(0, index + 1), copy, ...imageLayers.slice(index + 1)];
		selectedLayerId = copy.id;
		selectedId = null;
		toasts.success('Image layer duplicated');
	}

	/** Enable the cut-out with the image's REAL border color (white was only a
	 *  guess — a cream or transparent-ish background removed nothing). */
	async function enableLayerCutout(layer: MemeImageOverlay): Promise<void> {
		const color =
			(await layerAssets.sampleCornerColor(layer.src, () => {
				imageLayers = [...imageLayers];
			})) ?? '#ffffff';
		patchLayer(layer.id, { bg: { color, tolerance: 24 } });
	}

	// ---- eraser brush (cut-out cleanup) ---------------------------------------
	/** Layer whose box shows the brush surface; null = not erasing. */
	let erasingLayerId = $state<string | null>(null);
	/** Brush size as a percentage of the layer box's shorter side. */
	let eraseBrushPct = $state(Math.round(DEFAULT_ERASE_RADIUS * 100));
	const erasingLayer = $derived(imageLayers.find((layer) => layer.id === erasingLayerId) ?? null);

	function startLayerErase(id: string): void {
		const layer = imageLayers.find((item) => item.id === id);
		if (!layer) return;
		selectedLayerId = id;
		selectedId = null;
		selectedDrawingGroupId = null;
		selectedCueId = null;
		selectedBaseTrack = false;
		timingId = null;
		extraSelection = [];
		erasingLayerId = id;
	}

	function stopLayerErase(): void {
		erasingLayerId = null;
	}

	/** Commit one brush stroke: local box points → normalized image space. */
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

	function clearLayerErase(layerId: string): void {
		patchLayer(layerId, { erase: undefined });
	}

	// Leaving the layer (or losing it) ends the brush — the surface follows
	// the selection, so a stale id would paint the wrong image.
	$effect(() => {
		if (erasingLayerId && selectedLayerId !== erasingLayerId) erasingLayerId = null;
	});

	function patchLayer(id: string, patch: Partial<MemeImageOverlay>) {
		imageLayers = imageLayers.map((l) => (l.id === id ? { ...l, ...patch } : l));
	}

	/** Per-layer color look → CSS filter (mirror of render.ts's paint path). */
	function layerLookCss(layer: MemeImageOverlay): string {
		return layer.lookId && layer.lookId !== 'none' ? memeLookCss(layer.lookId) : 'none';
	}

	/** Reorder = z-order: later array slots paint on top (paintImageOverlays). */
	function moveLayerRow(id: string, dir: -1 | 1) {
		const idx = imageLayers.findIndex((l) => l.id === id);
		const next = idx + dir;
		if (idx < 0 || next < 0 || next >= imageLayers.length) return;
		const list = [...imageLayers];
		const [row] = list.splice(idx, 1);
		list.splice(next, 0, row!);
		imageLayers = list;
	}

	/** Arrange (user ask 2026-08-26 "move up to front, send to back"): z-order
	 *  extremes and single steps. front = last slot (paints on top of every
	 *  other layer), back = first slot. No-op safe at either end. */
	function arrangeLayer(id: string, to: 'front' | 'back' | 'up' | 'down') {
		if (to === 'up') return moveLayerRow(id, 1);
		if (to === 'down') return moveLayerRow(id, -1);
		const idx = imageLayers.findIndex((l) => l.id === id);
		if (idx < 0) return;
		const list = [...imageLayers];
		const [row] = list.splice(idx, 1);
		if (!row) return;
		if (to === 'front') list.push(row);
		else list.unshift(row);
		imageLayers = list;
	}

	/** One-shot playhead stamp for the NEXT layer added via the file picker
	 *  (the picker flow can't take arguments — set → click → consumed here). */
	let pendingLayerAtMs: number | null = null;

	/** Layer picker input → upload → layers. Multi-select lands one layer per
	 *  file; playhead inserts stagger 250ms apart (mirrors the GIF volley). */
	function onLayerFileInput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const picked = [...(input.files ?? [])];
		input.value = '';
		const atMs = pendingLayerAtMs;
		pendingLayerAtMs = null; // one-shot, always cleared
		const files = picked.filter((f) => f.type.startsWith('image/'));
		if (!files.length) {
			if (picked.length) toasts.error('Layers take PNG, GIF, JPEG, WebP or SVG images');
			return;
		}
		const room = MAX_IMAGE_OVERLAYS - imageLayers.length;
		if (room <= 0) {
			toasts.info(`Image layers max out at ${MAX_IMAGE_OVERLAYS}`);
			return;
		}
		if (files.length > room) {
			toasts.info(`Adding ${room} of ${files.length} — the layer cap is ${MAX_IMAGE_OVERLAYS}`);
		}
		layerBusy = true;
		Promise.all(
			files.slice(0, room).map((file, i) =>
				addImageLayer({ bytes: file, name: file.name }, undefined, {
					atMs: atMs !== null ? atMs + i * 250 : undefined
				}).catch((err) => toasts.error(err instanceof Error ? err.message : 'Layer upload failed'))
			)
		).finally(() => (layerBusy = false));
	}

	/** Replace a layer's image in place: keeps position, size, timing, look,
	 *  motion, opacity and flips — only src/aspect swap (user ask
	 *  2026-08-25: "layer image … change replaces image"). SVG inputs
	 *  rasterize through the same addImageLayer path. */
	async function replaceLayerImage(
		id: string,
		source: { url?: string; bytes?: Blob; name?: string }
	) {
		const original = imageLayers.find((l) => l.id === id);
		if (!original) return;
		let bytes: Blob | undefined = source.bytes;
		if (bytes && (await looksLikeSvg(bytes))) {
			const png = await rasterizeSvgBlob(bytes);
			if (!png) {
				toasts.error('That SVG could not be converted — try a PNG export from your design tool');
				return;
			}
			bytes = png;
		}
		let url = source.url?.trim() ?? '';
		if (!bytes && url) bytes = (await fetchLayerBlob(url)) ?? undefined;
		let aspect = original.aspect;
		if (bytes) {
			if (bytes.size > MAX_IMAGE_OVERLAY_BYTES) {
				toasts.error('That image is over the 8 MB layer cap');
				return;
			}
			aspect = (await probeAspect(bytes)) ?? aspect;
		}
		let src = url;
		if (bytes && !src) {
			try {
				const file = new File([bytes], source.name ?? 'layer', {
					type: bytes.type || 'image/png'
				});
				const uploaded = await media.upload(file, undefined, {
					pubkey: me?.pk,
					purpose: 'note'
				});
				src = uploaded.url;
			} catch {
				toasts.error('Layer upload failed — check your connection and try again');
				return;
			}
		}
		if (!layerSrcOk(src)) {
			toasts.error('Image layers need an https URL');
			return;
		}
		// Swap the row; per-src assets follow (release the old src when this
		// was its last reference, remember bytes + decode the new bitmap).
		// The brush mask belonged to the OLD pixels, so it does not carry over.
		imageLayers = imageLayers.map((l) =>
			l.id === id ? { ...l, src, aspect, erase: undefined } : l
		);
		if (!imageLayers.some((l) => l.src === original.src && l.id !== id)) {
			layerAssets.release(original.src);
		}
		if (bytes) layerAssets.rememberBytes(src, bytes);
		mediaLibrary.remember(src, source.name ?? '', bytes?.type);
		const ok = await cacheLayerBitmap(src);
		if (!ok) toasts.warning('Image replaced — but it failed to load (will retry on export)');
		else toasts.success('Layer image replaced');
	}

	/** One-shot layer id for the NEXT replace-image picker run (the file
	 *  picker flow can't take arguments — set → click → consumed here). */
	let replaceLayerForId: string | null = null;
	let replaceLayerInput = $state<HTMLInputElement | null>(null);

	/** Crop editor: applying keeps the selected source window at the same
	 * scale shown in the dialog, while preserving the layer center. */
	let croppingLayerId = $state<string | null>(null);
	const croppingLayer = $derived(imageLayers.find((l) => l.id === croppingLayerId) ?? null);

	function openLayerCrop(id: string) {
		if (busy) return;
		croppingLayerId = id;
	}

	function applyLayerCrop(
		id: string,
		crop: { x: number; y: number; w: number; h: number } | undefined
	) {
		const layer = imageLayers.find((l) => l.id === id);
		if (!layer) return;
		// `aspect` describes the CURRENT box (whole image until cropped, the
		// window afterwards) — wholeImageAspect inverts an existing crop back
		// to the whole-image ratio; no bitmap decode needed.
		const geo = croppedLayerGeometry(layer, crop, wholeImageAspect(layer));
		const realCrop = crop && (crop.w < 1 || crop.h < 1) ? crop : undefined;
		patchLayer(id, { ...geo, crop: realCrop });
		croppingLayerId = null;
		toasts.success(realCrop ? 'Layer cropped' : 'Crop cleared');
	}

	function onReplaceLayerInput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const picked = [...(input.files ?? [])];
		input.value = '';
		const id = replaceLayerForId;
		replaceLayerForId = null; // one-shot, always cleared
		const file = picked.find((f) => f.type.startsWith('image/'));
		if (!file) {
			if (picked.length) toasts.error('Layers take PNG, GIF, JPEG, WebP or SVG images');
			return;
		}
		if (!id) return;
		void replaceLayerImage(id, { bytes: file, name: file.name }).catch((err) =>
			toasts.error(err instanceof Error ? err.message : 'Could not replace that image')
		);
	}

	/** Direct-URL layer form. */
	async function addLayerFromUrl(atMs?: number) {
		const url = layerUrl.trim();
		if (!url || layerUrlBusy) return;
		layerUrlBusy = true;
		try {
			await addImageLayer({ url }, undefined, { atMs });
			layerUrl = '';
			showLayerUrlForm = false;
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not add that layer');
		} finally {
			layerUrlBusy = false;
		}
	}

	/** GIF-library pick → sticker-size layer (NOT the base media swap). */
	async function addLayerFromGifLib(gif: GifChoice, atMs?: number) {
		popovers.close();
		layerBusy = true;
		try {
			const aspect = gif.width && gif.height ? gif.width / gif.height : undefined;
			await addImageLayer({ url: gif.url }, aspect, { atMs });
		} finally {
			layerBusy = false;
		}
	}

	/** Insert another source straight from the current video: grab the frame at
	 *  the playhead, upload it, drop it on the stage as a movable image layer
	 *  (user request: “insert other source image-vdo”). */
	async function insertFrameLayer(): Promise<void> {
		if (!stageVideo) {
			toasts.error('Load a video first — then scrub to the frame you want');
			return;
		}
		layerBusy = true;
		try {
			const blob = await grabVideoFrame(stageVideo, Math.max(0, currentSourceSec()), {});
			const frame = new File([blob], `frame-${Date.now()}.jpg`, { type: 'image/jpeg' });
			await addImageLayer({ bytes: frame, name: frame.name });
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not grab that frame');
		} finally {
			layerBusy = false;
		}
	}

	let selectedLayerId = $state<string | null>(null);
	/** Expanded layer-timing row (mirrors the captions' timingId). */
	let layerTimingId = $state<string | null>(null);
	/** Timeline Image-@ insert popover + its inline URL form. */
	let tlImageMenuId = `meme-tl-image-${Math.random().toString(36).slice(2, 8)}`;
	let showTlLayerUrlForm = $state(false);
	let layerDrag: { id: string; dx: number; dy: number; mode: 'move' | 'resize' } | null = null;

	function onLayerPointerDown(
		event: PointerEvent,
		layer: MemeImageOverlay,
		mode: 'move' | 'resize' = 'move'
	) {
		if (busy) return;
		event.stopPropagation();
		const ref: StageRef = { kind: 'layer', id: layer.id };
		if (mode === 'move' && (event.metaKey || event.ctrlKey || event.shiftKey)) {
			toggleRefSelection(event, ref);
			return;
		}
		if (mode === 'move' && isSelectedRef('layer', layer.id) && selectionCount > 1) {
			beginGroupDrag(event, ref);
			return;
		}
		const box = stageBox?.getBoundingClientRect();
		if (!box) return;
		selectedLayerId = layer.id;
		selectedId = null;
		selectedDrawingGroupId = null;
		selectedCueId = null;
		selectedBaseTrack = false;
		timingId = null;
		extraSelection = [];
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		layerDrag = {
			id: layer.id,
			mode,
			dx: (event.clientX - box.left) / box.width - layer.x,
			dy: (event.clientY - box.top) / box.height - layer.y
		};
	}

	// ---- remix chain (plan §17 creator economy, rec #1) -----------------------
	/** What the current project derives from — attached to the published event
	 *  as `remix`/`meme` tags so the next creator in the chain can remix in
	 *  one tap. Cleared when the media is replaced or the studio resets. */
	let remixSource = $state<RemixSource | null>(null);
	/** Attribution credit for the source meme, stamped when remixing (§17.3). */
	let sourceCredit = $state('');

	// ---- value splits (CRE-008, section 7.2) ----------------------------------------
	/** Draft manifest - empty means "no splits declared" (opt-in); rows only
	 *  reach the wire once the 10,000-bps total is exact. */
	let splitRows = $state<SplitRow[]>([]);
	/** Drawer visibility for the splits editor below the license picker. */
	let splitsOpen = $state(false);
	const splitCheck = $derived(
		splitRows.length ? validateSplits(splitRows) : ({ ok: true } as const)
	);
	/** Advisory license menu (S-013) — labels kept human, codes on the wire. */
	let remixLabel = $state('');

	// ---- publish state --------------------------------------------------------
	let phase = $state<Phase>('idle');
	let progress = $state(0);
	let progressLabel = $state('');
	let powProgress = $state<PowProgress | null>(null);
	let showPow = $state(false);
	let pow = $state(powPrefs.state.lastDifficulty);
	let mineController: AbortController | undefined;

	const MAX_MEDIA_BYTES = 200 * 1024 * 1024;
	const SOFT_CAP = 300;
	const HARD_CAP = 1000;

	const me = $derived(identity.current);
	const busy = $derived(phase !== 'idle');
	const dirty = $derived(
		!!file ||
			overlays.some((o) => o.text.trim()) ||
			!!caption.trim() ||
			drawingGroups.length > 0 ||
			imageLayers.length > 0 ||
			sfxCues.length > 0
	);
	// A single kind-1 destination is a regular note post, so it gets the same
	// text capacity as the main composer. Mixed destinations retain the shorter
	// meme-caption limit shared by Bitz and Stories.
	const noteOnly = $derived(destinations.length === 1 && destinations[0] === 'note');
	const publicSoftCaptionLimit = $derived(noteOnly ? 4_000 : SOFT_CAP);
	const publicHardCaptionLimit = $derived(noteOnly ? 16_000 : HARD_CAP);
	const canPost = $derived(
		!!file && !busy && caption.length <= publicHardCaptionLimit && splitCheck.ok
	);
	/** Orientation of the EXPORTED file (artboard or source frame), not the
	 *  source media — a portrait clip cropped to a 16:9 artboard publishes as
	 *  kind 21 (landscape), matching what clients actually play. */
	const portrait = $derived(renderTarget.height >= renderTarget.width);
	const writeRelayCount = $derived(relays.list.filter((r) => r.write).length);
	const videoMemeSupported = $derived(
		(mediaKind !== 'video' && !(mediaKind === 'image' && sfxCues.length > 0)) ||
			canRenderVideoMeme()
	);
	const kindInfo = $derived.by(() => {
		const shortForm = publicVideoDurationSec <= SHORT_VIDEO_MAX_SECONDS;
		if (mediaKind === 'image') {
			// Sound-on-static ships as a video file, so publish under NIP-71.
			if (sfxCues.length > 0) {
				return portrait && shortForm
					? { label: 'Sound meme', kind: 22, nip: 'NIP-71' }
					: { label: 'Sound meme', kind: 21, nip: 'NIP-71' };
			}
			return { label: 'Photo meme', kind: 20, nip: 'NIP-68' };
		}
		if (mediaKind === 'video') {
			return portrait && shortForm
				? { label: 'Video meme', kind: 22, nip: 'NIP-71' }
				: { label: 'Video meme', kind: 21, nip: 'NIP-71' };
		}
		return null;
	});

	// ---- project history (undo / redo) -----------------------------------------
	/** One reversible step. Selections ride along so undo puts the user back on
	 *  the thing they were editing. Media itself is not part of history — a
	 *  different file is a different project (reset clears the stack). */
	interface ProjectHistoryEntry {
		overlays: MemeTextOverlay[];
		imageLayers: MemeImageOverlay[];
		drawingGroups: DrawingGroup[];
		sfxCues: MemeSfxCue[];
		fxWindows: FrameFxWindow[];
		speedWindows: SpeedWindow[];
		zoomWindows: typeof zoomWindows;
		videoClips: VideoClip[];
		/** Expert vs simple timeline: part of the project, so undo restores it. */
		expertTimeline: boolean;
		trimStartSec: number;
		trimEndSec: number | null;
		lookId: MemeLookId;
		lookIntensity: number;
		adjust: MemeAdjust;
		musicSoundId: string | null;
		musicGain: number;
		musicLoop: boolean;
		mediaZoom: number;
		mediaPanX: number;
		mediaPanY: number;
		pinnedLengthSec: number | null;
		selectedId: string | null;
		selectedLayerId: string | null;
		selectedDrawingGroupId: string | null;
		selectedCueId: string | null;
	}
	const HISTORY_LIMIT = 50;
	let projectHistory = $state<ProjectHistoryEntry[]>([]);
	let historyIndex = $state(-1);
	/** True while a snapshot is being applied — the recorder must not push it. */
	let applyingHistory = false;
	let historyTimer: ReturnType<typeof setTimeout> | undefined;

	function historySnapshot(): ProjectHistoryEntry {
		return $state.snapshot({
			overlays,
			imageLayers,
			drawingGroups,
			sfxCues,
			fxWindows,
			speedWindows,
			zoomWindows,
			videoClips,
			expertTimeline,
			trimStartSec,
			trimEndSec,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId,
			musicGain,
			musicLoop,
			mediaZoom,
			mediaPanX,
			mediaPanY,
			pinnedLengthSec,
			selectedId,
			selectedLayerId,
			selectedDrawingGroupId,
			selectedCueId
		}) as ProjectHistoryEntry;
	}

	function restoreHistoryEntry(entry: ProjectHistoryEntry): void {
		applyingHistory = true;
		clearTimeout(historyTimer);
		// The history array lives in $state, so entries are proxies —
		// structuredClone(proxy) throws and undo would silently do nothing.
		const plain = $state.snapshot(entry) as ProjectHistoryEntry;
		overlays = plain.overlays;
		imageLayers = plain.imageLayers;
		drawingGroups = plain.drawingGroups;
		sfxCues = plain.sfxCues;
		fxWindows = plain.fxWindows;
		speedWindows = plain.speedWindows;
		zoomWindows = plain.zoomWindows;
		videoClips = plain.videoClips;
		expertTimeline = plain.expertTimeline === true;
		trimStartSec = plain.trimStartSec;
		trimEndSec = plain.trimEndSec;
		lookId = plain.lookId;
		lookIntensity = plain.lookIntensity ?? 1;
		adjust = normalizeAdjust(plain.adjust);
		musicSoundId = plain.musicSoundId ?? null;
		musicGain = normalizeBedGain(plain.musicGain);
		musicLoop = plain.musicLoop !== false;
		mediaZoom = plain.mediaZoom;
		mediaPanX = plain.mediaPanX;
		mediaPanY = plain.mediaPanY;
		pinnedLengthSec = plain.pinnedLengthSec;
		selectedId = plain.selectedId;
		selectedLayerId = plain.selectedLayerId;
		selectedDrawingGroupId = plain.selectedDrawingGroupId;
		selectedCueId = plain.selectedCueId;
		clampPlayheadToTrimWindow();
		// Let the write batch flush before the recorder listens again.
		historyTimer = setTimeout(() => (applyingHistory = false), 0);
	}

	function undoProject(): void {
		if (historyIndex <= 0) return;
		historyIndex -= 1;
		restoreHistoryEntry(projectHistory[historyIndex]!);
	}
	function redoProject(): void {
		if (historyIndex >= projectHistory.length - 1) return;
		historyIndex += 1;
		restoreHistoryEntry(projectHistory[historyIndex]!);
	}
	function clearProjectHistory(): void {
		projectHistory = [];
		historyIndex = -1;
	}

	/** Debounced recorder: a drag or a burst of typing is one step. */
	$effect(() => {
		void overlays;
		void imageLayers;
		void drawingGroups;
		void sfxCues;
		void fxWindows;
		void speedWindows;
		void zoomWindows;
		void videoClips;
		void trimStartSec;
		void trimEndSec;
		void lookId;
		// The strength slider changes nothing else, so without this dependency a
		// dialled-back grade was invisible to the recorder and one undo jumped
		// past the look pick entirely.
		void lookIntensity;
		void adjust;
		void musicSoundId;
		void musicGain;
		void musicLoop;
		void mediaZoom;
		void mediaPanX;
		void mediaPanY;
		void pinnedLengthSec;
		if (applyingHistory) return;
		clearTimeout(historyTimer);
		historyTimer = setTimeout(() => {
			if (applyingHistory) return;
			const next = historySnapshot();
			const last = projectHistory[historyIndex];
			// Selection-only changes are not worth a step; compare creative state.
			if (last && JSON.stringify(last) === JSON.stringify(next)) return;
			projectHistory = [...projectHistory.slice(0, historyIndex + 1), next].slice(-HISTORY_LIMIT);
			historyIndex = projectHistory.length - 1;
		}, 350);
	});

	// ---- stage snapping ---------------------------------------------------------
	/** Center snap: within ~1.2% of the middle, the caption/layer locks to 0.5
	 *  and a guide shows what it snapped to (standard editor behaviour). */
	let stageSnap = $state<{ x: boolean; y: boolean }>({ x: false, y: false });

	function duplicateSelection(): void {
		if (selectionCount > 1) {
			duplicateSelectionGroup();
			return;
		}
		if (selectedId) {
			const original = overlays.find((o) => o.id === selectedId);
			if (!original) return;
			const { id: _drop, ...copy } = original;
			void _drop;
			const clone = makeOverlay({
				...copy,
				x: clamp01(original.x + 0.03),
				y: clamp01(original.y + 0.03)
			});
			overlays = [...overlays, clone];
			selectedId = clone.id;
			toasts.success('Caption duplicated');
			return;
		}
		if (selectedLayerId) {
			duplicateLayer(selectedLayerId);
			return;
		}
		if (selectedDrawingGroupId) {
			const group = drawingGroups.find((item) => item.id === selectedDrawingGroupId);
			if (!group || drawingGroups.length >= MAX_DRAWING_GROUPS) return;
			const clone: DrawingGroup = {
				...shiftDrawing(group, 0.03, 0.03),
				id: drawingId(),
				label: `${group.label} copy`,
				locked: false
			};
			drawingGroups = [...drawingGroups, clone];
			selectedDrawingGroupId = clone.id;
			toasts.success('Drawing duplicated');
		}
	}

	// ---- stage multi-selection (marquee + modifier click) ---------------------
	interface StageRef {
		kind: 'overlay' | 'layer' | 'drawing';
		id: string;
	}
	/** Extra selected objects beyond the primary selection. The inspector still
	 *  edits the primary one; these ride along for group move/duplicate/delete. */
	let extraSelection = $state<StageRef[]>([]);
	const selectionRefs = $derived.by<StageRef[]>(() => {
		const refs: StageRef[] = [];
		if (selectedId) refs.push({ kind: 'overlay', id: selectedId });
		if (selectedLayerId) refs.push({ kind: 'layer', id: selectedLayerId });
		// Only an explicitly picked drawing is part of the stage selection —
		// `selectedDrawingGroup` falls back to the first group for the panel.
		if (selectedDrawingGroupId) refs.push({ kind: 'drawing', id: selectedDrawingGroupId });
		for (const ref of extraSelection) {
			if (!refs.some((item) => item.kind === ref.kind && item.id === ref.id)) refs.push(ref);
		}
		return refs;
	});
	const selectionCount = $derived(selectionRefs.length);
	/** Style clipboard only applies to captions and image layers. */
	const selectionHasStyled = $derived(
		selectionRefs.some((ref) => ref.kind === 'overlay' || ref.kind === 'layer')
	);
	/** Ink box of the drawing picked on the stage (marquee or draw list). */
	const selectedDrawingOutline = $derived.by(() => {
		if (!selectedDrawingGroupId) return null;
		const group = drawingGroups.find((item) => item.id === selectedDrawingGroupId);
		return group ? drawingBounds(group) : null;
	});

	$effect(() => {
		void overlays;
		void imageLayers;
		void drawingGroups;
		const next = extraSelection.filter((ref) =>
			ref.kind === 'overlay'
				? overlays.some((overlay) => overlay.id === ref.id)
				: ref.kind === 'layer'
					? imageLayers.some((layer) => layer.id === ref.id)
					: drawingGroups.some((group) => group.id === ref.id)
		);
		// Only write when something actually vanished, so this cannot loop.
		if (next.length !== extraSelection.length) extraSelection = next;
	});

	function isSelectedRef(kind: StageRef['kind'], id: string): boolean {
		if (kind === 'overlay' && selectedId === id) return true;
		if (kind === 'layer' && selectedLayerId === id) return true;
		if (kind === 'drawing' && selectedDrawingGroupId === id) return true;
		return extraSelection.some((ref) => ref.kind === kind && ref.id === id);
	}

	function clearStageSelection(): void {
		selectedId = null;
		selectedLayerId = null;
		extraSelection = [];
		timingId = null;
		selectedCueId = null;
		selectedDrawingGroupId = null;
		selectedBaseTrack = false;
		erasingLayerId = null;
	}

	/** ⌘/⇧-click: add or remove one object without losing the primary one. */
	function toggleRefSelection(event: PointerEvent, ref: StageRef): void {
		event.stopPropagation();
		const inExtras = extraSelection.some((item) => item.kind === ref.kind && item.id === ref.id);
		if (inExtras) {
			extraSelection = extraSelection.filter(
				(item) => !(item.kind === ref.kind && item.id === ref.id)
			);
			return;
		}
		const isPrimary =
			(ref.kind === 'overlay' && selectedId === ref.id) ||
			(ref.kind === 'layer' && selectedLayerId === ref.id) ||
			(ref.kind === 'drawing' && selectedDrawingGroupId === ref.id);
		if (isPrimary) {
			// Demote the primary and promote the first extra (if any).
			const [next, ...rest] = extraSelection;
			extraSelection = rest;
			if (next?.kind === 'overlay') {
				selectedId = next.id;
				selectedLayerId = null;
				selectedDrawingGroupId = null;
			} else if (next?.kind === 'layer') {
				selectedLayerId = next.id;
				selectedId = null;
				selectedDrawingGroupId = null;
			} else if (next) {
				selectedDrawingGroupId = next.id;
				selectedId = null;
				selectedLayerId = null;
			} else {
				selectedId = null;
				selectedLayerId = null;
				selectedDrawingGroupId = null;
			}
			return;
		}
		extraSelection = [...extraSelection, ref];
	}

	// ---- marquee selection ------------------------------------------------------
	let marquee = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

	function stagePoint(event: PointerEvent): { x: number; y: number } | null {
		const box = stageBox?.getBoundingClientRect();
		if (!box) return null;
		return {
			x: (event.clientX - box.left) / box.width,
			y: (event.clientY - box.top) / box.height
		};
	}

	function startMarquee(event: PointerEvent): void {
		if (busy || drawActive || erasingLayerId) return;
		// Objects own their own pointerdown (and stop it); anything else is the
		// stage surface, including the media itself.
		const target = event.target as HTMLElement | null;
		if (target?.closest('[data-stage-object]')) return;
		const point = stagePoint(event);
		if (!point) return;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		marquee = { x0: point.x, y0: point.y, x1: point.x, y1: point.y };
	}

	function moveMarquee(event: PointerEvent): void {
		if (!marquee) return;
		const point = stagePoint(event);
		if (!point) return;
		marquee = { ...marquee, x1: point.x, y1: point.y };
	}

	function endMarquee(): void {
		const m: StageRect | null = marquee;
		marquee = null;
		if (!m) return;
		const rect = normalizeRect(m);
		// A click (not a drag) on empty space clears the selection.
		if (rect.tiny) {
			clearStageSelection();
			return;
		}
		const hits: StageRef[] = [
			...overlays
				.filter((o) => pointInRect(o.x, o.y, rect))
				.map((o) => ({ kind: 'overlay' as const, id: o.id })),
			...imageLayers
				.filter((l) => pointInRect(l.x, l.y, rect))
				.map((l) => ({ kind: 'layer' as const, id: l.id })),
			// Drawings have no single center: enclose their ink to pick them, so
			// a caption marquee that merely crosses a scribble leaves it alone.
			...drawingGroups
				.filter((group) => {
					if (!drawingVisibleAt(group, timelineActive ? stageMediaMs() : undefined)) return false;
					const box = drawingBounds(group);
					return !!box && rectContainsBox(rect, box);
				})
				.map((group) => ({ kind: 'drawing' as const, id: group.id }))
		];
		if (!hits.length) {
			clearStageSelection();
			return;
		}
		const [first, ...rest] = hits;
		if (first!.kind === 'overlay') {
			selectedId = first!.id;
			selectedLayerId = null;
			selectedDrawingGroupId = null;
		} else if (first!.kind === 'layer') {
			selectedLayerId = first!.id;
			selectedId = null;
			selectedDrawingGroupId = null;
		} else {
			selectedDrawingGroupId = first!.id;
			selectedId = null;
			selectedLayerId = null;
		}
		extraSelection = rest;
		timingId = null;
		selectedCueId = null;
		selectedBaseTrack = false;
	}

	// ---- group drag (multi-selection) --------------------------------------------
	let groupDrag: {
		startX: number;
		startY: number;
		items: Array<{ kind: StageRef['kind']; id: string; x: number; y: number }>;
		primary: StageRef;
		/** Last applied delta — drawings move incrementally from it so a clamp
		 *  at the frame edge never makes them drift off the rest of the group. */
		lastDx: number;
		lastDy: number;
	} | null = null;

	function beginGroupDrag(event: PointerEvent, primary: StageRef): void {
		const point = stagePoint(event);
		if (!point) return;
		const items: Array<{ kind: StageRef['kind']; id: string; x: number; y: number }> = [];
		for (const ref of selectionRefs) {
			if (ref.kind === 'overlay') {
				const overlay = overlays.find((o) => o.id === ref.id);
				if (overlay) items.push({ kind: 'overlay', id: ref.id, x: overlay.x, y: overlay.y });
			} else if (ref.kind === 'layer') {
				const layer = imageLayers.find((l) => l.id === ref.id);
				if (layer) items.push({ kind: 'layer', id: ref.id, x: layer.x, y: layer.y });
			} else {
				const group = drawingGroups.find((item) => item.id === ref.id);
				const box = group ? drawingBounds(group) : null;
				if (group && box)
					items.push({
						kind: 'drawing',
						id: ref.id,
						x: (box.minX + box.maxX) / 2,
						y: (box.minY + box.maxY) / 2
					});
			}
		}
		if (items.length < 2) return;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		groupDrag = { startX: point.x, startY: point.y, items, primary, lastDx: 0, lastDy: 0 };
	}

	function moveGroupDrag(event: PointerEvent): void {
		const group = groupDrag;
		const point = stagePoint(event);
		if (!group || !point) return;
		const origin = group.items.find(
			(item) => item.kind === group.primary.kind && item.id === group.primary.id
		);
		if (!origin) return;
		const sx = snapToCenter(clamp01(origin.x + (point.x - group.startX)));
		const sy = snapToCenter(clamp01(origin.y + (point.y - group.startY)));
		stageSnap = { x: sx.snapped, y: sy.snapped };
		// Drawings clamp the shared delta so their ink never leaves the frame;
		// everything else follows the same delta to stay rigid.
		let stepDx = sx.value - origin.x - group.lastDx;
		let stepDy = sy.value - origin.y - group.lastDy;
		const drawingIds = group.items.filter((item) => item.kind === 'drawing').map((item) => item.id);
		if (drawingIds.length) {
			const union = drawingsBounds(drawingGroups.filter((item) => drawingIds.includes(item.id)));
			if (union) {
				const allowed = clampDrawingDelta(union, stepDx, stepDy);
				stepDx = allowed.dx;
				stepDy = allowed.dy;
			}
		}
		const dx = group.lastDx + stepDx;
		const dy = group.lastDy + stepDy;
		group.lastDx = dx;
		group.lastDy = dy;
		const next = new Map(group.items.map((item) => [item.id, item]));
		overlays = overlays.map((overlay) => {
			const item = next.get(overlay.id);
			return item && item.kind === 'overlay'
				? { ...overlay, x: clamp01(item.x + dx), y: clamp01(item.y + dy) }
				: overlay;
		});
		imageLayers = imageLayers.map((layer) => {
			const item = next.get(layer.id);
			return item && item.kind === 'layer'
				? { ...layer, x: clamp01(item.x + dx), y: clamp01(item.y + dy) }
				: layer;
		});
		if (drawingIds.length && (stepDx || stepDy)) {
			drawingGroups = drawingGroups.map((drawing) =>
				drawingIds.includes(drawing.id) ? shiftDrawing(drawing, stepDx, stepDy) : drawing
			);
		}
	}

	function endGroupDrag(): void {
		groupDrag = null;
	}

	// ---- style clipboard + group actions ------------------------------------------
	/**
	 * The overlay half is `CaptionStyle` from meme/caption-preset.ts — the ONE
	 * list of appearance fields, shared with the preset chips. It used to be an
	 * inline shape, so outline width, bar opacity, alignment and karaoke were
	 * silently dropped by copy/paste as they were added.
	 */
	type CopiedStyle =
		| ({ kind: 'overlay' } & CaptionStyle)
		| {
				kind: 'layer';
				opacity?: number;
				rotate?: number;
				flipH?: boolean;
				flipV?: boolean;
				lookId?: string;
				motionId?: string;
		  };
	let copiedStyle = $state<CopiedStyle | null>(null);

	function copySelectionStyle(): void {
		const overlay = overlays.find((o) => o.id === selectedId);
		if (overlay) {
			copiedStyle = { kind: 'overlay', ...captionStyleOf(overlay) };
			toasts.info('Caption style copied');
			return;
		}
		const layer = imageLayers.find((l) => l.id === selectedLayerId);
		if (layer) {
			copiedStyle = {
				kind: 'layer',
				opacity: layer.opacity,
				rotate: layer.rotate,
				flipH: layer.flipH,
				flipV: layer.flipV,
				lookId: layer.lookId,
				motionId: layer.motionId
			};
			toasts.info('Layer style copied');
			return;
		}
		toasts.info('Select a caption or layer to copy its style');
	}

	function pasteSelectionStyle(): void {
		const style = copiedStyle;
		if (!style) return;
		if (style.kind === 'overlay') {
			const ids = selectionRefs.filter((ref) => ref.kind === 'overlay').map((ref) => ref.id);
			if (!ids.length) {
				toasts.info('Select a caption to paste the style');
				return;
			}
			const { kind: _kind, ...patch } = style;
			void _kind;
			overlays = overlays.map((overlay) => {
				if (!ids.includes(overlay.id)) return overlay;
				// Pasting a karaoke style onto an untimed caption needs a window,
				// or the pasted look would be indistinguishable from nothing.
				return { ...overlay, ...ensureKaraokeWindow(overlay, { ...patch }) };
			});
			toasts.success(`Style applied to ${ids.length} caption${ids.length === 1 ? '' : 's'}`);
			return;
		}
		const ids = selectionRefs.filter((ref) => ref.kind === 'layer').map((ref) => ref.id);
		if (!ids.length) {
			toasts.info('Select an image layer to paste the style');
			return;
		}
		const { kind: _kind, ...patch } = style;
		void _kind;
		for (const id of ids) patchLayer(id, patch);
		toasts.success(`Style applied to ${ids.length} layer${ids.length === 1 ? '' : 's'}`);
	}

	function duplicateSelectionGroup(): void {
		const overlayIds = selectionRefs.filter((ref) => ref.kind === 'overlay').map((ref) => ref.id);
		const layerIds = selectionRefs.filter((ref) => ref.kind === 'layer').map((ref) => ref.id);
		const drawingIds = selectionRefs.filter((ref) => ref.kind === 'drawing').map((ref) => ref.id);
		const clones: string[] = [];
		const copies: MemeTextOverlay[] = [];
		for (const overlay of overlays) {
			if (!overlayIds.includes(overlay.id)) continue;
			const { id: _drop, ...copy } = overlay;
			void _drop;
			const clone = makeOverlay({
				...copy,
				x: clamp01(overlay.x + 0.03),
				y: clamp01(overlay.y + 0.03)
			});
			clones.push(clone.id);
			copies.push(clone);
		}
		if (copies.length) overlays = [...overlays, ...copies];
		for (const id of layerIds) duplicateLayer(id);
		// Drawings copy in place (offset a touch) so the duplicate sits on top.
		const drawingClones: string[] = [];
		if (drawingIds.length && drawingGroups.length + drawingIds.length <= MAX_DRAWING_GROUPS) {
			const next: DrawingGroup[] = [];
			for (const group of drawingGroups) {
				next.push(group);
				if (!drawingIds.includes(group.id)) continue;
				const clone: DrawingGroup = {
					...shiftDrawing(group, 0.03, 0.03),
					id: drawingId(),
					label: `${group.label} copy`,
					locked: false
				};
				drawingClones.push(clone.id);
				next.push(clone);
			}
			drawingGroups = next;
		}
		if (clones.length) {
			selectedId = clones[0]!;
			selectedLayerId = null;
			selectedDrawingGroupId = null;
			extraSelection = clones.slice(1).map((id) => ({ kind: 'overlay' as const, id }));
		} else if (drawingClones.length && !layerIds.length) {
			selectedDrawingGroupId = drawingClones[0]!;
			selectedId = null;
			selectedLayerId = null;
			extraSelection = drawingClones.slice(1).map((id) => ({ kind: 'drawing' as const, id }));
		}
	}

	function deleteSelectionGroup(): void {
		const refs = [...selectionRefs];
		for (const ref of refs) {
			if (ref.kind === 'overlay') removeOverlay(ref.id);
			else if (ref.kind === 'layer') removeLayer(ref.id);
			else removeDrawingGroup(ref.id);
		}
		clearStageSelection();
	}

	/**
	 * Move every selected stage object by the same delta. Drawings go through
	 * `translateDrawingGroup`, which clamps to the frame as a whole, so a
	 * multi-object nudge can't tear a group apart or push ink off-canvas.
	 */
	function nudgeSelection(delta: { dx: number; dy: number }): void {
		const overlayIds = new Set(
			selectionRefs.filter((ref) => ref.kind === 'overlay').map((ref) => ref.id)
		);
		const layerIds = new Set(
			selectionRefs.filter((ref) => ref.kind === 'layer').map((ref) => ref.id)
		);
		const drawingIds = new Set(
			selectionRefs.filter((ref) => ref.kind === 'drawing').map((ref) => ref.id)
		);
		if (overlayIds.size) {
			overlays = overlays.map((overlay) =>
				overlayIds.has(overlay.id) ? nudgeOverlay(overlay, delta) : overlay
			);
		}
		if (layerIds.size) {
			imageLayers = imageLayers.map((layer) =>
				layerIds.has(layer.id) ? nudgeLayer(layer, delta) : layer
			);
		}
		if (drawingIds.size) {
			drawingGroups = drawingGroups.map((group) =>
				drawingIds.has(group.id) ? translateDrawingGroup(group, delta.dx, delta.dy) : group
			);
		}
	}

	// ---- drag logic (pointer events, works with touch) -----------------------
	let dragState: { id: string; dx: number; dy: number } | null = null;

	function onOverlayPointerDown(event: PointerEvent, overlay: MemeTextOverlay) {
		if (busy) return;
		event.stopPropagation();
		const ref: StageRef = { kind: 'overlay', id: overlay.id };
		if (event.metaKey || event.ctrlKey || event.shiftKey) {
			toggleRefSelection(event, ref);
			return;
		}
		if (isSelectedRef('overlay', overlay.id) && selectionCount > 1) {
			beginGroupDrag(event, ref);
			return;
		}
		const box = stageBox?.getBoundingClientRect();
		if (!box) return;
		selectedId = overlay.id;
		selectedLayerId = null;
		selectedDrawingGroupId = null;
		selectedCueId = null;
		selectedBaseTrack = false;
		timingId = null;
		extraSelection = [];
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		dragState = {
			id: overlay.id,
			dx: (event.clientX - box.left) / box.width - overlay.x,
			dy: (event.clientY - box.top) / box.height - overlay.y
		};
	}

	function onStagePointerMove(event: PointerEvent) {
		if (marquee) {
			moveMarquee(event);
			return;
		}
		if (groupDrag) {
			moveGroupDrag(event);
			return;
		}
		if (layerDrag) {
			const box = stageBox?.getBoundingClientRect();
			const layer = box ? imageLayers.find((l) => l.id === layerDrag!.id) : undefined;
			if (box && layer) {
				if (layerDrag.mode === 'resize') {
					// Pointer-to-center distance on the dominant axis, doubled =
					// the new edge (the followed corner reproduces `size` at rest;
					// aspect-ratio CSS keeps the box proportional — no stretching).
					const dxNorm = (event.clientX - box.left) / box.width - layer.x;
					const dyNorm = (event.clientY - box.top) / box.height - layer.y;
					const boxAspect = (layer.aspect || 1) * (box.height / box.width);
					const next =
						(Math.abs(dyNorm) > Math.abs(dxNorm) / boxAspect ? dyNorm : dxNorm / boxAspect) * 2;
					patchLayer(layer.id, { size: Math.min(0.9, Math.max(0.05, next)) });
				} else {
					const sx = snapToCenter(clamp01((event.clientX - box.left) / box.width - layerDrag.dx));
					const sy = snapToCenter(clamp01((event.clientY - box.top) / box.height - layerDrag.dy));
					stageSnap = { x: sx.snapped, y: sy.snapped };
					patchLayer(layer.id, { x: sx.value, y: sy.value });
				}
			}
			return;
		}
		if (!dragState) return;
		const box = stageBox?.getBoundingClientRect();
		if (!box) return;
		const sx = snapToCenter(clamp01((event.clientX - box.left) / box.width - dragState.dx));
		const sy = snapToCenter(clamp01((event.clientY - box.top) / box.height - dragState.dy));
		stageSnap = { x: sx.snapped, y: sy.snapped };
		overlays = overlays.map((o) =>
			o.id === dragState!.id ? { ...o, x: sx.value, y: sy.value } : o
		);
	}

	function endDrag() {
		stageSnap = { x: false, y: false };
		dragState = null;
		layerDrag = null;
	}

	/** One pointer-up path: group drag, marquee and single drag all clean up. */
	function endStagePointer(): void {
		endGroupDrag();
		endMarquee();
		endDrag();
	}

	/** Copy the renderer's own font stack so DOM preview ≙ canvas export. */
	function fontStack(font: MemeFont): string {
		const stacks: Record<MemeFont, string> = {
			impact: '"Impact", "Haettenschweiler", "Arial Black", sans-serif',
			sans: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
			serif: 'Georgia, "Times New Roman", serif',
			mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
		};
		return stacks[font];
	}

	/** A second stage element that shows the OUTGOING clip during a dissolve —
	 *  the stage could only ever show one picture, so a cross-dissolve used to
	 *  look like a hard cut until you exported. */
	let stageTailVideo = $state<HTMLVideoElement | null>(null);
	/** The dissolve under the playhead, or null. */
	const stageDissolve = $derived.by(() => {
		if (!expertTimeline || !videoClips.length) return null;
		const mapped = sourceTimeAt(videoClips, stageSeconds);
		if (!mapped) return null;
		const clip = videoClips[mapped.clipIndex];
		const prev = videoClips[mapped.clipIndex - 1];
		if (!clip || !prev) return null;
		const dur = clipDissolveSec(clip);
		if (dur <= 0) return null;
		const coverage = dissolveCoverageAt(clip, mapped.sourceSec);
		if (coverage >= 1) return null;
		const elapsed = Math.max(0, mapped.sourceSec - clip.startSec);
		return {
			coverage,
			tailSec: Math.max(prev.startSec, prev.endSec - dur) + elapsed
		};
	});

	/** Keep the tail element parked on its outgoing frame while a dissolve is
	 *  on screen; pause it otherwise so we never decode two streams for nothing. */
	$effect(() => {
		const tail = stageTailVideo;
		const dissolve = stageDissolve;
		if (!tail) return;
		if (!dissolve) {
			if (!tail.paused) tail.pause();
			return;
		}
		if (Math.abs(tail.currentTime - dissolve.tailSec) > 0.25) tail.currentTime = dissolve.tailSec;
		if (previewPlaying && tail.paused) void tail.play().catch(() => undefined);
		if (!previewPlaying && !tail.paused) tail.pause();
	});

	/** Live dip preview (expert timeline only): export second → clip → ramp.
	 *  The export paints the same ramp over everything, so this sits above the
	 *  captions and is pointer-transparent. */
	const stageDip = $derived.by(() => {
		if (!expertTimeline || !videoClips.length) return { coverage: 0, color: '#000000' };
		const mapped = sourceTimeAt(videoClips, stageSeconds);
		const clip = mapped ? videoClips[mapped.clipIndex] : null;
		if (!mapped || !clip) return { coverage: 0, color: '#000000' };
		return {
			coverage: dipCoverageAt(clip, mapped.sourceSec),
			color: clip.dipTo === 'white' ? '#ffffff' : '#000000'
		};
	});

	/** Stage-relative font size in px for a live overlay. */
	function overlayPx(overlay: MemeTextOverlay): number {
		const height = stageBox?.clientHeight || 480;
		return Math.max(10, overlay.size * height);
	}

	/** One styling expression for real overlays and AI ghost previews.
	 *  Mirrors `paintOverlay`: the element is anchored at (x,y) and `translate`
	 *  carries the alignment, the outline scales with the font size, and the
	 *  bar uses the same colour rule + opacity as the export. */
	function overlayCss(overlay: MemeTextOverlay): string {
		const px = overlayPx(overlay);
		const align = overlay.align ?? 'center';
		const { shiftX, origin } = captionAlignLayout(align);
		// 8-neighbour offset ring ≈ canvas strokeText (which centres the line).
		const edge = Math.max(1, (px * (overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH)) / 2);
		// Outline colour follows the canvas rule (shared helper — the DOM used
		// to hard-code black while the export inverted).
		const outline = captionOutlineColor(overlay);
		const shadow = overlay.stroke
			? `text-shadow:${CAPTION_OUTLINE_RING.map(
					([dx, dy]) => `${dx * edge}px ${dy * edge}px 0 ${outline}`
				).join(',')}, 0 0 ${edge * 3}px rgba(0,0,0,0.8);`
			: '';
		const barFill = captionBarFill(overlay);
		const hasText = overlay.text.trim().length > 0;
		const bar =
			overlay.bar && hasText
				? overlay.barFull
					? `background:${barFill}; border-radius:0; padding: ${CAPTION_BAR.padY / 2}em ${CAPTION_BAR.padX}em;`
					: `background:${barFill}; border-radius: ${CAPTION_BAR.radius}em; padding: ${CAPTION_BAR.padY / 2}em ${CAPTION_BAR.padX}em;`
				: '';
		const lineHeight = (overlay.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2);
		// A full-width subtitle bar spans the stage; the anchor/translate pair
		// that positions a hugging caption no longer applies.
		const fullBar = overlay.bar && overlay.barFull && hasText;
		const box = fullBar
			? `left:0; width:100%; max-width:100%; translate:0 -50%; top:${overlay.y * 100}%;`
			: `left:${overlay.x * 100}%; top:${overlay.y * 100}%; translate:${shiftX} -50%;`;
		return `${box} transform-origin:${origin} 50%; line-height:${lineHeight}; text-align:${align}; color:${overlay.color}; font-family:${fontStack(overlay.font)}; font-size:${px}px; ${shadow}${bar}${overlayFxStyle(overlay)}`;
	}

	// Re-paint live overlays onto the WYSIWYG stage. The video's own `ontimeupdate`
	// updates `stageSeconds`, and $derived overlay lists pick up timing windows —
	// no manual rAF loop needed.

	// ---- media handling ------------------------------------------------------
	function revokePreview() {
		if (previewUrl) URL.revokeObjectURL(previewUrl);
		previewUrl = '';
	}
	function reset() {
		stopPerformanceRecording();
		revokePreview();
		file = null;
		mediaKind = null;
		meta = null;
		resetGif();
		lookIntensity = 1;
		adjust = { ...DEFAULT_ADJUST };
		musicSoundId = null;
		musicGain = DEFAULT_BED_GAIN;
		musicLoop = true;
		sfxCues = [];
		overlays = [];
		zoomWindows = [];
		fxWindows = [];
		speedWindows = [];
		drawingGroups = [];
		drawingUndo = [];
		drawingRedo = [];
		clearProjectHistory();
		currentSlotId = null;
		performanceTakes = [];
		performanceReviewId = null;
		selectedDrawingGroupId = null;
		for (const layer of imageLayers) layerAssets.release(layer.src);
		imageLayers = [];
		selectedLayerId = null;
		layerDrag = null;
		selectedId = null;
		timingId = null;
		caption = '';
		captionMentions = [];
		altText = '';
		sensitive = false;
		confirmDiscard = false;
		showTemplateSave = false;
		templateName = '';
		preserveLayoutOnNextMedia = false;
		remixSource = null;
		remixLabel = '';
		sourceCredit = '';
		trimStartSec = 0;
		trimEndSec = null;
		playbackRate = 1;
		expertTimeline = false;
		videoClips = [];
		selectedClipId = null;
		pinnedLengthSec = null;
		resetFraming();
		clearPoster();
		phase = 'idle';
		progress = 0;
		progressLabel = '';
		powProgress = null;
		mineController = undefined;
	}

	function resetGif() {
		gif?.close();
		gif = null;
	}

	/** A staged GIF/WebP reel starts on the artboard immediately: video bases
	 *  autoplay and the mobile editor runs its GIF clock from the pick, so a
	 *  decoded base used to look broken on desktop (frame 0 until Play). The
	 *  transport still pauses/scrubs it; this only covers the moment a source
	 *  lands. Single-frame files stay parked on their only frame. */
	function autoplayGifPreview(decoded: DecodedGif) {
		previewSeconds = 0;
		stageSeconds = 0;
		previewPlaying = decoded.frames.length > 1;
	}

	// Static + sound-cue stage: no media element drives the clock, so a plain
	// ticker advances stageSeconds through cue-track duration while playing.
	// (Same contract as the GIF effect below: pause → scrub repaints, play →
	// real-time loop so the timeline playhead, cue ticks and overlay fx ride it.)
	$effect(() => {
		const playing = previewPlaying && mediaKind !== 'video' && !gif && timelineDurationSec > 0;
		if (!playing) return;
		const startedAt = performance.now() - previewSeconds * 1000;
		let raf = 0;
		const tick = () => {
			const elapsed = (performance.now() - startedAt) / 1000;
			const looped = elapsed % timelineDurationSec;
			previewSeconds = looped;
			stageSeconds = looped;
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	});

	// GIF stage preview: repaint on the animation-frame clock while a decoded
	// GIF is loaded. stageSeconds doubles as the SFX cue playhead. Transport:
	// paused → paint the scrubbed frame; playing → advance the clock in real
	// time (the timeline playhead and overlay fx ride the same value).
	$effect(() => {
		const canvas = gifStageCanvas;
		const decoded = gif;
		const playing = previewPlaying;
		if (!decoded || !canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		canvas.width = decoded.width;
		canvas.height = decoded.height;
		let raf = 0;
		if (playing) {
			// Real-time clock, looped to the GIF duration. Start from the current
			// playhead WITHOUT tracking it: the paint loop writes previewSeconds
			// every frame, and a tracked read re-ran this effect each frame —
			// resetting canvas.width (clearing the drawn frame) before the
			// browser could composite it, so a playing GIF rendered black.
			const startedAt = performance.now() - untrack(() => previewSeconds) * 1000;
			const paint = () => {
				const elapsed = (performance.now() - startedAt) / 1000;
				const looped = elapsed % decoded.duration;
				previewSeconds = looped;
				stageSeconds = looped;
				ctx.fillStyle = '#000';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				paintGifFrameAt(
					ctx,
					decoded,
					looped,
					canvas,
					composeZoomWithFraming(
						mediaTransform,
						zoomTransformAt(zoomWindows, Math.round(looped * 1000))
					)
				);
				if (fxWindows.length) paintFxFrame(ctx, fxWindows, Math.round(looped * 1000), canvas);
				raf = requestAnimationFrame(paint);
			};
			raf = requestAnimationFrame(paint);
			return () => cancelAnimationFrame(raf);
		}
		// Paused / scrubbing: paint the current playhead once per change.
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		paintGifFrameAt(
			ctx,
			decoded,
			previewSeconds,
			canvas,
			composeZoomWithFraming(
				mediaTransform,
				zoomTransformAt(zoomWindows, Math.round(previewSeconds * 1000))
			)
		);
		if (fxWindows.length) paintFxFrame(ctx, fxWindows, Math.round(previewSeconds * 1000), canvas);
	});

	async function acceptFile(
		next: File | null,
		opts: { keepRemix?: boolean; keepLayout?: boolean } = {}
	) {
		if (!next) return;
		const isGif = next.type === 'image/gif';
		const isWebp = next.type === 'image/webp' || /\.webp$/i.test(next.name);
		const kind = next.type.startsWith('video/')
			? ('video' as const)
			: next.type.startsWith('image/')
				? ('image' as const)
				: null;
		if (!kind) {
			toasts.error('Memes start from a picture, GIF or video');
			return;
		}
		if (next.size > MAX_MEDIA_BYTES) {
			toasts.error(`That file is ${humanBytes(next.size)} — the cap is 200 MB`);
			return;
		}
		if (busy) return;
		const keepLayout = opts.keepLayout || preserveLayoutOnNextMedia;
		confirmDiscard = false;
		revokePreview();
		file = next;
		mediaKind = kind;
		// Poster frames belong to the previous clip — drop them on any media change.
		clearPoster();
		// A length preset belongs to the previous GIF's duration.
		pinnedLengthSec = null;
		// Fresh media breaks the remix lineage (the remix handoff opts back in
		// via keepRemix — e.g. when the source media failed to fetch and the
		// creator picks their own clip for the remixed layout).
		if (!opts.keepRemix) {
			remixSource = null;
			remixLabel = '';
		}
		meta = null;
		previewPlaying = false;
		expertTimeline = false;
		videoClips = [];
		selectedClipId = null;
		// Swaps may keep the caption layout + layers + cues (normalized coords
		// make them media-agnostic); a fresh pick starts clean, as before.
		if (!keepLayout) {
			overlays = [];
			imageLayers = [];
			selectedLayerId = null;
			sfxCues = [];
			zoomWindows = [];
			fxWindows = [];
			speedWindows = [];
			selectedId = null;
			timingId = null;
		}
		// A new draft created from a saved template keeps its layout for exactly
		// one source selection, then fresh picks return to their normal behavior.
		preserveLayoutOnNextMedia = false;
		previewUrl = URL.createObjectURL(next);
		// Animated GIF/WebP files decode into a timed frame reel (overlay timing +
		// SFX cues ride the stage clock). Static images and videos skip this entirely.
		if (isGif && canDecodeGif()) {
			try {
				const decoded = await decodeGif(await next.arrayBuffer());
				resetGif();
				gif = decoded;
				meta = { width: decoded.width, height: decoded.height, duration: decoded.duration };
				autoplayGifPreview(decoded);
			} catch (e) {
				resetGif();
				toasts.warning(`${(e as Error).message} — publishing it as a static image`);
			}
		} else if (isWebp) {
			const bytes = await next.arrayBuffer();
			if (isAnimatedWebp(bytes)) {
				if (!canDecodeAnimatedWebp()) {
					resetGif();
					toasts.info(
						'Animated WebP editing needs a browser with ImageDecoder — publishing as a static image'
					);
				} else {
					try {
						const decoded = await decodeAnimatedWebp(bytes);
						resetGif();
						gif = decoded;
						meta = { width: decoded.width, height: decoded.height, duration: decoded.duration };
						autoplayGifPreview(decoded);
					} catch (e) {
						resetGif();
						toasts.warning(`${(e as Error).message} — publishing it as a static image`);
					}
				}
			} else {
				resetGif();
			}
		} else {
			resetGif();
			if (isGif) toasts.info('Animated editing needs Chrome/Edge — publishing as static image');
		}
	}

	function onFileInput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		// "Keep captions" is a source-bar toggle, so the plain Replace picker must
		// honour it — it used to be ignored here while the URL/GIF/queue paths
		// respected it, which made the checkbox look broken.
		void acceptFile(input.files?.[0] ?? null, { keepLayout: keepLayoutOnSwap });
		input.value = '';
		pickFormat = 'all'; // one scoped pick — later choosers see everything again
	}

	function onVideoMetadata(e: Event) {
		const video = e.currentTarget as HTMLVideoElement;
		if (video.videoWidth) {
			meta = {
				width: video.videoWidth,
				height: video.videoHeight,
				duration: Number.isFinite(video.duration) ? video.duration : undefined
			};
			// Frame strip bed: thumbnails generate once per clip (detached copy,
			// never yanks the stage around).
			if (meta.duration && !frameThumbs.length) buildFrameThumbs(video, meta.duration);
		}
	}

	function onImageLoad(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		if (img.naturalWidth) meta = { width: img.naturalWidth, height: img.naturalHeight };
	}

	function clearMedia() {
		if (busy) return;
		revokePreview();
		file = null;
		mediaKind = null;
		meta = null;
		resetGif();
		lookIntensity = 1;
		adjust = { ...DEFAULT_ADJUST };
		musicSoundId = null;
		musicGain = DEFAULT_BED_GAIN;
		musicLoop = true;
		sfxCues = [];
		overlays = [];
		zoomWindows = [];
		fxWindows = [];
		speedWindows = [];
		drawingGroups = [];
		drawingUndo = [];
		drawingRedo = [];
		selectedDrawingGroupId = null;
		selectedId = null;
		timingId = null;
		fxId = null;
		imageLayers = [];
		selectedLayerId = null;
		layerAssets.releaseAll();
		previewPlaying = false;
		previewSeconds = 0;
		stageSeconds = 0;
		remixSource = null;
		remixLabel = '';
		sourceCredit = '';
	}

	/** Stash a remix payload handed over from the bitz page: loads the source
	 *  (fresh overlay/cue ids) into the studio. Runs while the studio is open —
	 *  the composer is already usable on the fallback “pick your own clip” path. */
	let remixLoading = $state(false);
	let remixLoadLabel = $state('');
	let remixLoadPercent = $state(0);

	async function consumeRemixHandoff(handoff: RemixHandoff) {
		// Big sources stream off the relay CDN — show byte-level progress
		// instead of a dead stage while the route chunk + media both land.
		remixLoading = true;
		remixLoadLabel = handoff.label || 'a bitz';
		remixLoadPercent = 0;
		try {
			// Use the same source-loader as the rest of the studio. Besides keeping
			// the media/type/200 MB checks consistent, this retries CORS-hostile
			// image sources through the approved image proxy. The old bespoke fetch
			// attempted videos direct-only and showed a generic failure even when a
			// valid source could otherwise be loaded.
			const source = await fetchSourceFile(handoff.mediaUrl, {
				label: 'remix-source',
				accept: handoff.mediaType,
				maxBytes: MAX_SOURCE_BYTES,
				onProgress: (percent) => {
					remixLoadPercent = percent;
				}
			});
			if (!source.ok || !source.file)
				throw new Error(source.error ?? 'Could not load source media');
			// keepRemix: loading the source media IS the remix path — lineage stays.
			await acceptFile(source.file, { keepRemix: true });
		} catch (error) {
			const detail = error instanceof Error ? error.message : 'Could not load source media';
			toasts.warning(`${detail} — choose your own clip below to continue this remix`);
		} finally {
			remixLoading = false;
		}
		const applied = applyRemixPayload({
			overlays: handoff.overlays,
			sfxCues: handoff.sfxCues,
			...(handoff.lookId && handoff.lookId !== 'none'
				? { lookId: handoff.lookId, lookIntensity: handoff.lookIntensity }
				: {}),
			...(handoff.adjust ? { adjust: normalizeAdjust(handoff.adjust) } : {}),
			...(handoff.imageLayers?.length ? { imageLayers: handoff.imageLayers } : {}),
			...(handoff.zoomWindows?.length ? { zoomWindows: handoff.zoomWindows } : {}),
			...(handoff.fxWindows?.length ? { fxWindows: handoff.fxWindows } : {}),
			...(handoff.speedWindows?.length ? { speedWindows: handoff.speedWindows } : {})
		});
		overlays = applied.overlays;
		sfxCues = applied.sfxCues;
		zoomWindows = applied.zoomWindows;
		fxWindows = applied.fxWindows;
		// Speed ramps: state round-trips through remix today (wire `s`); the
		// studio UI to edit/preview them ships in V2 per the speed-track plan.
		speedWindows = applied.speedWindows;
		// Remix layers arrive as remote URLs already — cache bitmaps for the stage.
		imageLayers = applied.imageLayers;
		for (const layer of applied.imageLayers) {
			void cacheLayerBitmap(layer.src);
			void layerAssets.cacheGif(layer.src);
		}
		selectedId = overlays[0]?.id ?? null;
		// The source's color look rides the handoff (wire `l`) — apply it so the
		// remix starts where the original ended up, WYSIWYG with its export.
		if (applied.lookId !== 'none') {
			lookId = applied.lookId;
			lookIntensity = applied.lookIntensity;
		}
		adjust = applied.adjust;
		remixSource = { eventId: handoff.eventId, pubkey: handoff.pubkey, relays: handoff.relays };
		remixLabel = handoff.label || 'a bitz';
		// S-013: automatic attribution — credit the source author on publish.
		sourceCredit = `remix of ${remixLabel}`.slice(0, 140);
		toasts.info(`Remixing ${remixLabel} — make it yours, then publish`, 5000);
	}

	// Consume a pending remix the moment the studio opens (the bitz page sets
	// the handoff then flips `open`). A failing fetch must not wedge the side
	// effect — the error path still applies the layout so the creator isn't blocked.
	$effect(() => {
		if (!open || !remixHandoff) return;
		const handoff = remixHandoff;
		void consumeRemixHandoff(handoff);
	});

	/** Consumed-template bookkeeping (one-shot latch so the effect re-runs safely). */
	let templateAppliedId = '';
	/** Start-with-template (studio home → studio): apply the saved layout once
	 * on first open — fresh ids keep each use independently editable. */
	$effect(() => {
		if (!open || !templateHandoff) return;
		if (templateAppliedId === templateHandoff.id) return;
		templateAppliedId = templateHandoff.id;
		// Fresh ids so re-using the template never aliases the saved copy.
		overlays = templateHandoff.overlays.map((o, i) => ({ ...o, id: `${templateHandoff.id}-${i}` }));
		selectedId = overlays[0]?.id ?? null;
		timingId = null;
		toasts.info('Layout applied — swap captions for this meme');
	});

	/** Consumed-slot bookkeeping (one-shot latch). */
	let slotOpenedId = '';
	/** Resume-slot handoff (studio home → studio): restore the full WIP once. */
	$effect(() => {
		if (!open || !slotHandoff) return;
		if (slotOpenedId === slotHandoff) return;
		slotOpenedId = slotHandoff;
		void openSlot(slotHandoff);
	});

	/** Consumed-sound bookkeeping (one-shot latch, mirrors the slot path). */
	let soundSeedAppliedId = '';
	/** Sound handoff (Sounds page "Use sound"): stage the picked sound as the
	 *  first cue once the studio opens. A remix/template/slot that lands in
	 *  the same navigation wins — the seed only fires on a CLEAN cue sheet. */
	$effect(() => {
		if (!open || !soundHandoff) return;
		if (soundSeedAppliedId === soundHandoff.id) return;
		soundSeedAppliedId = soundHandoff.id;
		if (sfxCues.length) return;
		if (soundHandoff.kind === 'synth') {
			addSfxCue(soundHandoff.id as MemeSfxId);
			toasts.info(
				`${soundHandoff.label ?? sfxLabels[soundHandoff.id as MemeSfxId]} staged at the playhead`,
				3500
			);
		} else {
			// Custom library sound ("use this sound" from a bitz video): resolve
			// + stage it the same way the sound picker does.
			addCustomCueById(soundHandoff.id);
			toasts.info(`${soundHandoff.label ?? 'That sound'} staged at the playhead`, 3500);
		}
	});

	// ---- sound from a video (TikTok-style "use this sound") ------------------
	let videoSoundBusy = $state(false);
	/** Recent video bitz from this session — tap to lift their audio. */
	const videoSoundSources = $derived(
		[
			...new Map(
				bitzSession.reels.filter((r) => r.mediaType === 'video').map((r) => [r.id, r])
			).values()
		]
			.slice(-8)
			.reverse()
			.map((r) => ({
				id: r.id,
				label: reelSoundLabel(r),
				url: r.mediaUrl,
				// Keep the same mirror retry behavior as the Bitz feed's Sound
				// button. Relays often retain an event after one media host expires.
				fallbacks: r.mediaFallbacks ?? [],
				thumb: r.thumb
			}))
	);

	function reelSoundLabel(reel: ReelNote): string {
		const line =
			reel.content
				.split('\n')
				.map((s) => s.trim())
				.find((s) => s.length) ?? '';
		return (
			line
				.replace(/^#\S+\s*/g, '')
				.slice(0, 24)
				.trim() || 'a bitz'
		);
	}

	function urlSoundLabel(url: string): string {
		try {
			const u = new URL(url);
			return `${u.hostname.split('.')[0]} sound`.slice(0, 40);
		} catch {
			return 'video sound';
		}
	}

	/** Extract a video's audio → library → cue at the playhead. */
	async function addSoundFromVideo(source: {
		label: string;
		url: string;
		fallbacks?: string[];
	}): Promise<void> {
		if (videoSoundBusy) return;
		videoSoundBusy = true;
		const label = source.label.trim() || urlSoundLabel(source.url);
		try {
			let extracted: Awaited<ReturnType<typeof extractVideoAudio>> | null = null;
			let lastError = '';
			for (const url of [...new Set([source.url, ...(source.fallbacks ?? [])])].slice(0, 3)) {
				try {
					extracted = await extractVideoAudio(url, { label });
					break;
				} catch (error) {
					lastError = error instanceof Error ? error.message : '';
				}
			}
			if (!extracted) throw new Error(lastError || 'Could not grab that sound');
			const { file, durationSec, trimmed } = extracted;
			const saved = await soundIO.importBlob(file, durationSec, 'device', label);
			if (!saved) return;
			addCustomCueById(saved.id);
			if (trimmed) toasts.info('Trimmed to the first 15s (video extraction cap)', 3500);
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not grab that sound');
		} finally {
			videoSoundBusy = false;
		}
	}

	// ---- overlay editing -------------------------------------------------------
	function addOverlay(y = 0.5) {
		if (overlays.length >= 12) {
			toasts.info('Twelve captions is the meme limit');
			return;
		}
		// Free-write: manually added captions keep YOUR casing (the classic
		// all-caps look is a template thing — the Aa toggle flips either way).
		const overlay = makeOverlay({ y, caps: false });
		overlays = [...overlays, overlay];
		selectedId = overlay.id;
		timingId = null;
	}

	/** Timeline insert (user request): a caption born AT the playhead with a 2s
	 *  window — timed sources get punch-in captions without opening the timing
	 *  popover; static sources fall back to an always-visible caption. */
	function addCaptionAtPlayhead(): void {
		if (busy) return;
		if (overlays.length >= 12) {
			toasts.info('Twelve captions is the meme limit');
			return;
		}
		const atMs = stageMediaMs();
		const overlay = makeOverlay({
			y: 0.5,
			caps: false,
			...(timelineActive ? { startMs: atMs, endMs: atMs + 2000 } : {})
		});
		overlays = [...overlays, overlay];
		selectedId = overlay.id;
		timingId = overlay.id; // open the timing row so the window is immediately tweakable
	}

	function removeOverlay(id: string) {
		overlays = overlays.filter((o) => o.id !== id);
		if (selectedId === id) selectedId = null;
		if (timingId === id) timingId = null;
	}

	function patchOverlay(id: string, patch: Partial<MemeTextOverlay>) {
		overlays = overlays.map((o) => (o.id === id ? { ...o, ...patch } : o));
	}

	/** Is this caption color from outside the preset palette (custom picker)? */
	/** Reorder = z-order: later array slots paint on top (render.ts paintAll). */
	function moveOverlayRow(id: string, dir: -1 | 1) {
		const idx = overlays.findIndex((o) => o.id === id);
		const next = idx + dir;
		if (idx < 0 || next < 0 || next >= overlays.length) return;
		const list = [...overlays];
		const [row] = list.splice(idx, 1);
		list.splice(next, 0, row!);
		overlays = list;
	}

	function moveOverlay(id: string, dy: number) {
		const overlay = overlays.find((o) => o.id === id);
		if (!overlay) return;
		patchOverlay(id, { y: clamp01(overlay.y + dy) });
	}

	/** Give every caption the look of one caption (the "All" chip). */
	function applyCaptionLookToAll(id: string): void {
		const next = applyStyleToAll(overlays, id);
		if (next === overlays) return;
		overlays = next;
		toasts.success('Look applied to every caption');
	}

	/** Templates APPEND onto existing captions (bug fix: applying one used to
	 *  wipe every manually-added caption/sticker). An empty stage takes the
	 *  layout whole; a busy one gets the rows added below the existing work,
	 *  near-duplicates nudged down so they don't stack. */
	function addTemplateOverlays(rows: MemeTextOverlay[], label: string) {
		if (busy || !rows.length) return;
		const appending = overlays.length > 0;
		const room = MAX_OVERLAYS - overlays.length;
		if (room <= 0) {
			toasts.info('Twelve captions is the meme limit — remove one first');
			return;
		}
		const take = rows
			.slice(0, room)
			.map((row) =>
				overlays.some((o) => o.text.trim().toLowerCase() === row.text.trim().toLowerCase())
					? { ...row, y: clamp01(row.y + 0.08) }
					: row
			);
		if (rows.length > room) {
			toasts.info(`Added ${room} of ${rows.length} — the caption cap is ${MAX_OVERLAYS}`);
		}
		overlays = [...overlays, ...take];
		selectedId = take[take.length - 1]?.id ?? null;
		timingId = null;
		toasts.info(appending ? `${label} appended to your captions` : `${label} template applied`);
	}

	/** Image Meme layouts (p.784): pure caption scaffolds — same merge path
	 *  as video templates, minus the timed tracks. */
	function applyImageLayout(layout: MemeImageLayout) {
		if (busy) return;
		addTemplateOverlays(layout.overlays(), layout.label);
	}

	function applyTemplate(template: Template) {
		if (busy) return;
		addTemplateOverlays(template.overlays(), template.label);
		// Timed templates (spec Layer 3): the cue sheet, zoom punches and
		// frame-fx windows ride along. Video bases get the full show; on an
		// image base the cues still work (sound-on-static) and the timed
		// overlays animate once a cue makes the timeline live.
		const cues = template.sfxCues?.() ?? [];
		if (cues.length) {
			const room = 16 - sfxCues.length;
			if (room > 0) sfxCues = [...sfxCues, ...normalizeSfxCues(cues.slice(0, room))];
		}
		const zooms = template.zoomWindows?.() ?? [];
		if (zooms.length) zoomWindows = normalizeZoomWindows([...zoomWindows, ...zooms]);
		const fx = template.fxWindows?.() ?? [];
		if (fx.length) fxWindows = normalizeFxWindows([...fxWindows, ...fx]);
		const speeds = template.speedWindows?.() ?? [];
		if (speeds.length) speedWindows = normalizeSpeedWindows([...speedWindows, ...speeds]);
		// Buddy sticker layers (₿ pack): merged like every other track —
		// capped, fresh ids via makeImageOverlay, never clobbering user work.
		const figures = template.imageLayers?.() ?? [];
		if (figures.length) {
			const room = Math.max(0, MAX_IMAGE_OVERLAYS - imageLayers.length);
			const take = figures.slice(0, room);
			if (take.length) {
				imageLayers = [...imageLayers, ...take];
				for (const l of take) void cacheLayerBitmap(l.src);
			}
		}
	}

	/** Re-apply a user-saved layout — fresh ids so each overlay is editable.
	 *  v2 rows also restore their timed tracks (cues/zoom/fx/speed/stickers).
	 */
	function applySavedTemplate(id: string) {
		if (busy) return;
		const saved = memeTemplates.list.find((t) => t.id === id);
		if (!saved) return;
		addTemplateOverlays(memeTemplates.apply(saved), `“${saved.label}”`);
		const extras = memeTemplates.applyExtras(saved);
		if (extras.sfxCues?.length) {
			const room = 16 - sfxCues.length;
			if (room > 0) sfxCues = [...sfxCues, ...extras.sfxCues.slice(0, room)];
		}
		if (extras.zoomWindows?.length)
			zoomWindows = normalizeZoomWindows([...zoomWindows, ...extras.zoomWindows]);
		if (extras.fxWindows?.length)
			fxWindows = normalizeFxWindows([...fxWindows, ...extras.fxWindows]);
		if (extras.speedWindows?.length)
			speedWindows = normalizeSpeedWindows([...speedWindows, ...extras.speedWindows]);
		if (extras.imageLayers?.length) {
			const room = Math.max(0, MAX_IMAGE_OVERLAYS - imageLayers.length);
			const take = extras.imageLayers.slice(0, room);
			if (take.length) {
				imageLayers = [...imageLayers, ...take];
				for (const l of take) void cacheLayerBitmap(l.src);
			}
		}
	}

	/** Snapshot the whole studio state into a named slot (media ≤ cap). */
	async function saveCurrentSlot(): Promise<void> {
		if (!dirty) {
			toasts.error('Nothing to save yet — pick media or add captions first');
			return;
		}
		let media: { dataUrl?: string; blobId?: string; name: string; mimeType: string } | null = null;
		if (file) {
			try {
				media = await memeSlots.saveMediaFile(file);
			} catch {
				// Fallback keeps small projects usable in browsers that block IndexedDB.
				if (file.size <= MAX_SLOT_BYTES) media = await mediaToDraftDataUrl(file);
				else
					toasts.warning(
						'Project saved without its source file — this browser blocked project media storage'
					);
			}
		}
		// Updating an existing draft with an empty name field keeps its label;
		// the store would otherwise fall back to "Slot N" and silently rename it.
		const existingLabel = currentSlotId
			? memeSlots.list.find((slot) => slot.id === currentSlotId)?.label
			: undefined;
		const saved = memeSlots.save({
			...(currentSlotId ? { id: currentSlotId } : {}),
			label: slotName.trim() || existingLabel || '',
			media,
			mediaKindValue: mediaKind,
			overlays,
			sfxCues,
			imageLayers,
			drawingGroups,
			caption,
			altText,
			sensitive,
			destination: destinations[0] ?? 'bitz',
			destinations,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId,
			musicGain,
			musicLoop,
			// Expert cuts export as the clip list, so the slot must carry it. The
			// trim window stored alongside is the CLIP ENVELOPE (min start / max
			// end) so surfaces that don't understand clips (mobile) still open a
			// sane window instead of the full source.
			trimStartSec:
				expertTimeline && videoClips.length
					? Math.min(...videoClips.map((clip) => clip.startSec))
					: trimStartSec,
			trimEndSec:
				expertTimeline && videoClips.length
					? Math.max(...videoClips.map((clip) => clip.endSec))
					: trimEndSec,
			playbackRate,
			// Timed tracks are part of the work — a draft that drops them is a lie.
			...(fxWindows.length ? { fxWindows } : {}),
			...(speedWindows.length ? { speedWindows } : {}),
			...(zoomWindows.length ? { zoomWindows } : {}),
			...(expertTimeline && videoClips.length
				? { clips: videoClips.map((clip) => ({ ...clip })), expertTimeline: true }
				: {})
		});
		slotName = '';
		currentSlotId = saved.id;
		toasts.success(`Draft “${saved.label}” saved`);
	}

	/** Restore a slot onto the stage — a full WIP handoff, not a layout swap. */
	async function openSlot(id: string): Promise<void> {
		if (busy) return;
		const slot = memeSlots.list.find((s) => s.id === id);
		if (!slot) return;
		slotBusyId = id;
		try {
			const mediaFile = await memeSlots.slotMediaFile(slot);
			// A slot is a complete WIP snapshot, not an overlay to merge onto the
			// current editor. Clear first so a caption-only/large-media slot cannot
			// accidentally inherit the previous meme's source or layers.
			reset();
			if (mediaFile) {
				await acceptFile(mediaFile, { keepRemix: false, keepLayout: false });
			} else if (slot.media) {
				toasts.warning('The saved media could not be restored — choose the source again');
			} else {
				toasts.info('This slot has no embedded media — choose the source to continue');
			}
			overlays = slot.overlays.map((o) => ({ ...o }));
			sfxCues = slot.sfxCues.map((c) => ({ ...c }));
			imageLayers = slot.imageLayers.map((l) => ({ ...l }));
			drawingGroups = normalizeDrawingGroups(slot.drawingGroups);
			for (const layer of imageLayers) {
				void cacheLayerBitmap(layer.src);
				void layerAssets.cacheGif(layer.src);
			}
			fxWindows = normalizeFxWindows(slot.fxWindows);
			speedWindows = normalizeSpeedWindows(slot.speedWindows);
			zoomWindows = normalizeZoomWindows(slot.zoomWindows);
			caption = slot.caption;
			altText = slot.altText ?? '';
			sensitive = slot.sensitive;
			destinations = slot.destinations?.length ? [...slot.destinations] : [slot.destination];
			lookId = memeLookOf(slot.lookId);
			lookIntensity = memeLookIntensityOf(slot.lookIntensity);
			adjust = normalizeAdjust(slot.adjust);
			musicSoundId = slot.musicSoundId ?? null;
			musicGain = normalizeBedGain(slot.musicGain);
			musicLoop = slot.musicLoop !== false;
			selectedId = overlays[0]?.id ?? null;
			selectedDrawingGroupId = drawingGroups[0]?.id ?? null;
			timingId = null;
			if (slot.mediaKindValue === 'video') {
				trimStartSec = slot.trimStartSec;
				trimEndSec = slot.trimEndSec;
				playbackRate = slot.playbackRate;
				// Expert cuts are the exported sequence — restore the list, not the
				// envelope window that was stored for clip-unaware surfaces.
				if (slot.clips?.length) {
					videoClips = slot.clips.map((clip) => ({ ...clip }));
					expertTimeline = slot.expertTimeline !== false;
					selectedClipId = videoClips[0]?.id ?? null;
				}
			}
			currentSlotId = id;
			toasts.info(`Draft “${slot.label}” restored`);
			popovers.close();
		} finally {
			slotBusyId = '';
		}
	}

	function removeSlot(id: string) {
		memeSlots.remove(id);
		if (currentSlotId === id) currentSlotId = null;
	}

	function duplicateSlot(id: string) {
		const copy = memeSlots.duplicate(id);
		if (!copy) return;
		toasts.success(`Save point duplicated as “${copy.label}”`);
	}

	function renameSlot(id: string, label: string) {
		const renamed = memeSlots.rename(id, label);
		if (!renamed) {
			toasts.error('A save point name is required');
			return;
		}
		toasts.success(`Renamed to “${renamed.label}”`);
	}

	function saveCurrentTemplate() {
		if (busy) return;
		if (!overlays.some((o) => o.text.trim())) {
			toasts.error('Add at least one caption before saving a template');
			return;
		}
		try {
			// v2: capture the timed tracks with the layout — cues, zoom
			// punches, frame-fx, speed ramps and sticker layers all ride.
			const saved = memeTemplates.save(templateName, overlays, 'i-lucide-bookmark', {
				sfxCues,
				zoomWindows,
				fxWindows,
				speedWindows,
				imageLayers
			});
			toasts.push(`Template “${saved.label}” saved`, 'success', 4000);
			showTemplateSave = false;
			templateName = '';
		} catch (e) {
			toasts.error((e as Error).message);
		}
	}

	function removeSavedTemplate(id: string) {
		memeTemplates.remove(id);
		toasts.info('Template deleted');
	}

	// ---- SFX cues -------------------------------------------------------------
	/** Drop a cue at the current playhead (or 0 for static sources). */
	function addSfxCue(sfx: MemeSfxId) {
		if (sfxCues.length >= 16) {
			toasts.error('Sound cues cap out at 16');
			return;
		}
		const cue = normalizeSfxCue({ sfx, atMs: performanceClockMs(), gain: 1 });
		if (cue) {
			sfxCues = [...sfxCues, cue];
			selectedCueId = cue.id;
			selectedId = null;
			selectedLayerId = null;
			selectedDrawingGroupId = null;
			selectedBaseTrack = false;
		}
	}
	/** One-tap sound-pad action for drawing/performance mode: audition and
	 * commit the same movable cue at the current project clock. */
	function addLiveSfxCue(sfx: MemeSfxId) {
		previewSfx(sfx);
		addSfxCue(sfx);
	}

	/** Timeline tick drag: move a cue to a new time (wire ms model). */
	function retimeSfxCue(id: string, atMs: number) {
		sfxCues = sfxCues.map((c) => (c.id === id ? { ...c, atMs: Math.max(0, Math.round(atMs)) } : c));
	}

	/** Timeline trim-handle drag: cut a cue's play length. `null` (or a
	 *  ~full-length value) resets to the sound's natural length. */
	/** In/out trim from the waveform editor: offset = start inside the sound,
	 *  duration = play length. null clears that side. */
	function setSfxCueTrim(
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
	}

	function trimSfxCue(id: string, durationMs: number | null) {
		sfxCues = sfxCues.map((c) => {
			if (c.id !== id) return c;
			if (durationMs === null || durationMs >= cueNaturalSec(c) * 1000 - 50) {
				if (c.durationMs === undefined) return c;
				const rest = { ...c };
				delete rest.durationMs;
				return rest;
			}
			return { ...c, durationMs: Math.max(50, Math.round(durationMs)) };
		});
	}

	function moveSfxCueLane(id: string, lane: number) {
		sfxCues = sfxCues.map((c) =>
			c.id === id ? { ...c, lane: Math.max(0, Math.min(3, lane)) } : c
		);
	}

	/** Dialog adapter: stage a custom cue by library sound id. */
	function addCustomCueById(soundId: string) {
		const sound = soundLibrary.list.find((s) => s.id === soundId);
		if (!sound) {
			toasts.error('That sound is missing from this device');
			return;
		}
		addCustomCue(sound);
	}

	/** Dialog adapter: preview a custom sound by library id. */
	function previewSoundById(soundId: string) {
		const sound = soundLibrary.list.find((s) => s.id === soundId);
		if (sound) void previewSound(sound);
		else {
			// Shared-only sound (not imported yet): import-then-play would be the
			// full UX; for now the dialog lists imported ones in My sounds.
			toasts.info('Import this sound from Shared first, then preview it');
		}
	}

	/** Snap every caption window onto the cue sheet in order — one caption per
	 *  beat (#2 sound-timed captions). Captions beyond the cue count keep their
	 *  windows; static sources stay static. */
	function syncCaptionsToCues() {
		if (busy) return;
		if (!sfxCues.length) {
			toasts.info('Add a sound cue first — captions snap to cue points');
			return;
		}
		if (!overlays.length) {
			toasts.info('Add captions first — each one snaps to the next cue');
			return;
		}
		overlays = syncOverlaysToCues(overlays, sfxCues);
		toasts.success(
			`Captions snapped to ${Math.min(overlays.length, sfxCues.length)} cue${sfxCues.length === 1 ? '' : 's'}`
		);
	}

	function removeSfxCue(id: string) {
		sfxCues = sfxCues.filter((c) => c.id !== id);
		if (selectedCueId === id) selectedCueId = null;
	}

	let previewSfxSource: AudioBufferSourceNode | null = null;
	let previewSfxCtx: AudioContext | null = null;
	let previewSfxRun = 0;

	/** Stop whichever layer sound is currently auditioning. */
	function stopSfxPreview(): void {
		previewSfxRun += 1;
		try {
			previewSfxSource?.stop();
		} catch {
			/* source already ended */
		}
		previewSfxSource = null;
		void previewSfxCtx?.close().catch(() => undefined);
		previewSfxCtx = null;
	}

	function stopSoundPreview(): void {
		stopSfxPreview();
		soundIO.stopPreview();
	}

	/** Audition one recipe immediately so placement isn't guesswork. An
	 *  optional `limitMs`/`offsetMs` plays only the cue's cut of the recipe and
	 *  `gain` mirrors the cue's level — the audition must match the export. */
	function previewSfx(sfx: MemeSfxId, limitMs?: number, offsetMs?: number, gain = 1) {
		void (async () => {
			stopSoundPreview();
			const run = previewSfxRun;
			const { renderSfxTrack, scheduleSfx } = await import('$lib/meme/sfx');
			const offsetSec = offsetMs && offsetMs > 0 ? offsetMs / 1000 : 0;
			const naturalSec = SFX_RECIPES[sfx].duration;
			const limitSec = limitMs ? Math.min(naturalSec - offsetSec, limitMs / 1000) : undefined;
			const playSec = limitSec ?? Math.max(0.05, naturalSec - offsetSec);
			const schedule = scheduleSfx(
				[
					{
						id: 'preview',
						sfx,
						atMs: 0,
						gain: Math.min(1, Math.max(0, gain)),
						...(offsetSec > 0 ? { offsetMs: Math.round(offsetSec * 1000) } : {}),
						...(limitSec ? { durationMs: Math.round(limitSec * 1000) } : {})
					}
				],
				playSec + 0.25
			);
			const OfflineCtx = window.OfflineAudioContext;
			if (!OfflineCtx) return;
			const buffer = await renderSfxTrack(schedule, playSec + 0.25, OfflineCtx);
			if (run !== previewSfxRun) return;
			const AudioCtx = window.AudioContext;
			if (!AudioCtx) return;
			const ctx = new AudioCtx();
			if (run !== previewSfxRun) {
				void ctx.close().catch(() => undefined);
				return;
			}
			const source = ctx.createBufferSource();
			source.buffer = buffer;
			source.connect(ctx.destination);
			previewSfxCtx = ctx;
			previewSfxSource = source;
			source.start();
			source.onended = () => {
				if (previewSfxSource === source) {
					previewSfxSource = null;
					previewSfxCtx = null;
				}
				void ctx.close().catch(() => undefined);
			};
		})();
	}

	// ---- export + publish ----------------------------------------------------
	function track(phaseName: Phase, label: string, percent?: number) {
		phase = phaseName;
		progressLabel = label;
		if (percent !== undefined) progress = percent;
	}

	/** Seek-then-grab the composed frame at `timeSec` and stage it as poster. */
	async function pickPosterAt(timeSec: number): Promise<void> {
		if (!stageVideo) {
			toasts.error('The preview is still loading');
			return;
		}
		try {
			const blob = await grabVideoFrame(stageVideo, Math.max(0, timeSec), {
				lookCss,
				overlays
			});
			posterBlob = blob;
			posterDataUrl = await new Promise<string>((resolve) => {
				const fr = new FileReader();
				fr.onload = () => resolve(String(fr.result));
				fr.readAsDataURL(blob);
			});
			posterUploadedUrl = null; // re-upload lazily at publish
			posterAtSec = Math.max(0, timeSec);
			toasts.success('Poster frame staged');
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : 'Could not grab that frame');
		}
	}

	function clearPoster() {
		posterBlob = null;
		posterDataUrl = null;
		posterUploadedUrl = null;
		posterAtSec = null;
		frameThumbs = [];
	}

	/** Scrub the stage preview to the strip playhead (pause so it holds).
	 *  Clamped to the export window so the stage never parks on a frame the
	 *  cut excludes — and routed through scrubPreview so the main timeline,
	 *  cue preview and overlay painting all follow one clock. */
	function scrubTo(sec: number) {
		if (mediaKind === 'video') {
			const end = trimEndSec ?? meta?.duration ?? 0;
			scrubPreview(Math.max(trimStartSec, Math.min(end, sec)));
			return;
		}
		scrubPreview(sec);
	}

	/** Generate the strip's ~8 thumbnails once metadata + preview exist. */
	function buildFrameThumbs(video: HTMLVideoElement, durationSec: number): void {
		const canvas = document.createElement('canvas');
		canvas.width = 120;
		canvas.height = Math.max(
			40,
			Math.round((120 * video.videoHeight) / Math.max(1, video.videoWidth))
		);
		const ctx = canvas.getContext('2d');
		const cols = Math.min(8, Math.max(4, Math.round(durationSec)));
		const grab = document.createElement('video');
		grab.src = video.currentSrc || video.src;
		grab.muted = true;
		grab.playsInline = true;
		grab.preload = 'auto';
		const urls: string[] = [];
		void (async () => {
			await new Promise<void>((resolve) => {
				grab.onloadedmetadata = () => resolve();
				setTimeout(resolve, 4000);
			});
			for (let i = 0; i < cols; i++) {
				const t = Math.min(durationSec - 0.05, (durationSec * (i + 0.5)) / cols);
				if (!Number.isFinite(t) || t < 0) continue;
				await new Promise<void>((resolve) => {
					grab.onseeked = () => resolve();
					setTimeout(resolve, 3000);
					grab.currentTime = Math.max(0, t);
				});
				if (!ctx) continue;
				ctx.drawImage(grab, 0, 0, canvas.width, canvas.height);
				urls.push(canvas.toDataURL('image/jpeg', 0.5));
			}
			grab.removeAttribute('src');
			if (urls.length) frameThumbs = urls;
		})();
	}

	// ---- output format (export + publish share exportMeme) -------------------
	/** `auto` keeps the inferred format (GIF base → recorded video, static +
	 *  cue → sound video, plain static → JPEG, video → video). The explicit
	 *  options let creators ship the SAME composition as a still, a true
	 *  looping .gif, or a video regardless of the source type. */
	let exportFormat = $state<MemeExportFormat>('auto');
	/** Human-readable *actual* output. Auto follows the same rules as exportMeme. */
	const outputFormatLabel = $derived.by(() => {
		if (exportFormat === 'image') return 'Image';
		if (exportFormat === 'gif') return 'GIF';
		if (exportFormat === 'video') return 'Video';
		if (gif) return 'GIF';
		if (mediaKind === 'image') return sfxCues.length ? 'Video' : 'Image';
		return 'Video';
	});

	/** JPEG still of the current frame — works from ANY source (video draws
	 *  the element's current frame; GIF paints the playhead frame). */
	async function exportStillImageMeme(): Promise<File> {
		track('rendering', 'Rendering still…', 30);
		await tick();
		const a = document.createElement('canvas');
		a.width = renderTarget.width;
		a.height = renderTarget.height;
		const ctx = a.getContext('2d');
		if (!ctx) throw new Error('Canvas is not available in this browser');
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, a.width, a.height);
		if (!(mediaKind === 'video' && stageVideo) && !gif && !stageImg) {
			throw new Error('The preview is still loading');
		}
		paintMemeBase(ctx, a, {
			mediaKind,
			gif,
			stageImg,
			stageVideo,
			lookCss,
			mediaTransform: composeZoomWithFraming(
				mediaTransform,
				zoomTransformAt(zoomWindows, stageMediaMs())
			),
			fxWindows: fxWindows.length ? fxWindows : undefined,
			// Media clock, not the stage clock: expert mode's playhead is export
			// time, while fx windows (and the zoom above) are media-timed.
			fxAtMs: stageMediaMs(),
			stageSeconds: stageMediaMs() / 1000
		});
		paintImageOverlays(
			ctx,
			renderImageLayers,
			(src) => layerAssets.bitmaps.get(src) ?? null,
			a,
			undefined,
			layerAssets.painterFor
		);
		paintDrawingGroups(ctx, drawingGroups, a);
		paintAll(ctx, overlays, a);
		const enc = stillEncode(exportSettings.stillFormat, exportSettings.jpegQuality);
		const blob = await new Promise<Blob | null>((res) => a.toBlob(res, enc.mime, enc.quality));
		if (!blob) throw new Error('Could not encode the still');
		return new File([blob], `meme-${Date.now()}.${enc.ext}`, { type: enc.mime });
	}

	/** True looping GIF — offline (not recorder-bound): repaint the whole
	 *  composition at fixed steps and encode. Image/GIF bases only; video
	 *  sources keep the recorder path (video→GIF would need seek-stepping). */
	async function exportAnimatedGifMeme(): Promise<File> {
		if (mediaKind === 'video') {
			throw new Error('GIF export starts from an image or GIF base — pick Image or Video');
		}
		if (!stageImg && !gif) throw new Error('The preview is still loading');
		// The loop runs as long as the LONGEST moving part — base GIF, sound
		// cues, or an animated LAYER (the old base/cue-only derivation froze a
		// GIF layer placed over a static base into a single-frame export).
		// Steps ride the source's real frame boundaries, so the encoded loop
		// plays the original frames at their original holds; a shorter Length
		// pick still trims (longer picks can't extend — the NETSCAPE loop tag
		// handles repetition).
		const layerFrameSets = imageLayers
			.map((layer) => layerAssets.gifs.get(layer.src)?.frames)
			.filter((f): f is NonNullable<typeof f> => !!f && f.length > 0);
		// Replay drawings are timeline content too. Without a GIF base, animated
		// layer, or sound cue, they used to produce only the t=0 still frame.
		const replayEndMs = drawingGroups.reduce((latest, group) => {
			if (group.playback !== 'replay') return latest;
			const strokeEnd = group.strokes.reduce(
				(end, stroke) => Math.max(end, stroke.points[stroke.points.length - 1]?.atMs ?? 0),
				0
			);
			return Math.max(latest, group.startMs + strokeEnd);
		}, 0);
		const plan = planGifExport(
			gif?.frames,
			layerFrameSets,
			Math.max(sfxCues.length ? cueTrackDurationSec(sfxCues, cueLengthSec) : 0, replayEndMs / 1000),
			pinnedLengthSec
		);
		// GIFs stay light: ≤640px long edge, ≤360 frames.
		const scale = Math.min(1, 640 / Math.max(renderTarget.width, renderTarget.height));
		const a = document.createElement('canvas');
		a.width = Math.max(2, Math.round(renderTarget.width * scale) & ~1);
		a.height = Math.max(2, Math.round(renderTarget.height * scale) & ~1);
		const ctx = a.getContext('2d');
		if (!ctx) throw new Error('Canvas is not available in this browser');
		const frameCount = plan.steps.length;
		if (plan.capped) {
			toasts.info('GIF capped at 360 frames — trim or drop cues for a shorter loop');
		}
		const frames: GifEncodeFrame[] = [];
		// GIF plans sample frame *starts*. Settle the last canvas through the
		// final replay point so a line ending during the last frame hold is kept.
		for (let i = 0; i < frameCount; i++) {
			const step = plan.steps[i]!;
			const t = step.atSec;
			const drawingAtMs = i === frameCount - 1 ? Math.max(t * 1000, replayEndMs) : t * 1000;
			track(
				'rendering',
				`Painting GIF frame ${i + 1}/${frameCount}…`,
				Math.round((i / frameCount) * 80)
			);
			ctx.fillStyle = '#000';
			ctx.fillRect(0, 0, a.width, a.height);
			// Mod so the base LOOPS when a layer/cue extends past one pass
			// (mirrors the recorder path) instead of freezing on its last
			// frame for the rest of the window.
			const baseSec = gif && gif.duration > 0 ? t % gif.duration : t;
			paintMemeBase(ctx, a, {
				mediaKind,
				gif,
				stageImg,
				stageVideo,
				lookCss,
				// Zoom punches at the looped media time — the SAME clock the
				// preview and the recorder path compose on, so the offline .gif
				// is WYSIWYG (previously this passed the static framing and
				// silently dropped the zoom track).
				mediaTransform: composeZoomWithFraming(
					mediaTransform,
					zoomTransformAt(zoomWindows, Math.round(baseSec * 1000))
				),
				stageSeconds: baseSec,
				fxWindows: fxWindows.length ? fxWindows : undefined
			});
			paintImageOverlays(
				ctx,
				renderImageLayers,
				(src) => layerAssets.bitmaps.get(src) ?? null,
				a,
				t * 1000,
				layerAssets.painterFor
			);
			paintDrawingGroups(ctx, drawingGroups, a, drawingAtMs);
			paintAll(ctx, overlays, a, t * 1000);
			frames.push({ source: await createImageBitmap(a), delayMs: step.delayMs });
		}
		track('rendering', 'Encoding GIF…', 85);
		const blob = await encodeAnimatedGif(frames, { width: a.width, height: a.height });
		for (const f of frames) {
			const src = f.source as ImageBitmap;
			if (typeof src.close === 'function') src.close();
		}
		return new File([blob], `meme-${Date.now()}.gif`, { type: 'image/gif' });
	}

	async function exportMeme(): Promise<File> {
		if (!file || !mediaKind) throw new Error('Pick a picture, GIF or video first');
		// Layer readiness: a layer without a bitmap silently vanishes from the
		// render — retry once, then say which layers will be skipped or frozen.
		if (imageLayers.length) {
			const missing: number[] = [];
			const frozen: number[] = [];
			for (let i = 0; i < imageLayers.length; i++) {
				const layer = imageLayers[i]!;
				const src = layer.src;
				// Cut-out layers export from the processed PNG — make sure it exists
				// before recording starts (the stage effect may still be running).
				const ready =
					layer.bg || layer.erase?.length
						? await layerAssets.ensureLayerRender(
								src,
								{ bg: layer.bg, erase: layer.erase },
								() => (imageLayers = [...imageLayers])
							)
						: await cacheLayerBitmap(src);
				if (!ready) missing.push(i + 1);
				// Animated-image decode retry right before recording — held bytes make this
				// local and certain; failure means the layer freezes at frame 1.
				if ((await layerAssets.cacheGif(src)) === false && layerAssets.isAnimatedSource(src))
					frozen.push(i + 1);
			}
			if (missing.length) {
				toasts.warning(
					`Layer${missing.length > 1 ? 's' : ''} ${missing.join(', ')} failed to load — skipped in this export`,
					4000
				);
			}
			if (frozen.length) {
				toasts.warning(
					`Animated layer${frozen.length > 1 ? 's' : ''} ${frozen.join(', ')} will export as a still frame${
						canDecodeGif()
							? ` — the GIF failed to decode (${layerAssets.lastGifDecodeError || 'unknown'})`
							: ' — animated layers need Chrome or Edge'
					}`,
					6000
				);
			}
		}
		// Explicit output format (user choice beats inference):
		//   image → JPEG still of the current frame, from ANY source
		//   gif   → true looping .gif (image/GIF bases; video→gif is recorder-
		//           bound, so the chip is disabled for video sources)
		//   video → the recorder stack (static sources need a cue = a clock)
		if (exportFormat === 'image') return exportStillImageMeme();
		if (exportFormat === 'gif') return exportAnimatedGifMeme();
		if (exportFormat === 'video') {
			if (!canRenderVideoMeme()) {
				throw new Error('This browser cannot export video memes — try Chrome/Edge');
			}
			if (gif) return exportGifMeme();
			if (mediaKind === 'image') {
				// A sound cue is the usual clock for a still, but a Ken Burns move
				// is one too — otherwise having motion picked would still refuse.
				if (!sfxCues.length && exportSettings.stillMotion === 'none') {
					throw new Error(
						'A video export needs a timeline — add a sound cue, pick a still motion, or use Image / GIF'
					);
				}
				return exportStaticVideoMeme();
			}
			// video source → the normal video branch below
		}
		// Auto (the old inference):
		if (gif) return exportGifMeme();
		if (mediaKind === 'image') {
			// Sound-on-static rides the recorder stack as a short video so the
			// SFX track can ship; a silent static meme stays a JPEG.
			if (sfxCues.length > 0) return exportStaticVideoMeme();
			if (!stageImg) throw new Error('The preview is still loading');
			track('rendering', 'Rendering meme…');
			await tick();
			const blob = await renderImageMeme(stageImg, overlays, {
				lookCss,
				imageLayers: renderImageLayers,
				bitmaps: layerAssets.bitmaps,
				target: renderTarget,
				quality: exportSettings.jpegQuality,
				stillFormat: exportSettings.stillFormat,
				mediaTransform,
				fxWindows: fxWindows.length ? fxWindows : undefined,
				// The still is the CURRENT frame — fx evaluate at the stage
				// playhead (media time), not a hardcoded 0.
				fxAtMs: stageMediaMs()
			});
			const enc = stillEncode(exportSettings.stillFormat, exportSettings.jpegQuality);
			return new File([blob], `meme-${Date.now()}.${enc.ext}`, { type: enc.mime });
		}
		if (!stageVideo) throw new Error('The preview is still loading');
		if (!canRenderVideoMeme()) {
			throw new Error('This browser cannot export video memes — try Chrome/Edge or use a picture');
		}
		track('rendering', 'Recording meme video…', 0);
		await tick();
		// Cue mix (synth + custom) rides alongside any source audio; attached
		// inside renderVideoMeme via the extra-track hook below.
		// Cue mix is built on the EXPORT timeline: with clips the cue moves to
		// its clip's slot (and is dropped when that second was cut); otherwise
		// media time is re-mapped by the trim window. Both integrate the speed
		// ramps, then compress by the base playbackRate.
		const exportCues = exportClipWindows
			? retimeCuesToClips(sfxCues, videoClips, speedWindows, playbackRate)
			: shiftCuesForExportWithSpeeds(
					sfxCues,
					speedWindows,
					trimStartSec,
					playbackRate,
					mediaSpanExportSec
				);
		// Export audio length follows the same curve — ramped spans shrink/grow
		// the timeline the cues live on.
		const cueTrack = await cueAudioTrack(
			mediaSpanExportSec,
			exportCues,
			libraryDecodeSound,
			musicBed
		);
		const extraTracks: MediaStreamTrack[] = [];
		if (cueTrack) extraTracks.push(cueTrack);
		const { blob, mimeType } = await renderVideoMeme(stageVideo, overlays, {
			signal: mineController?.signal,
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			extraTracks,
			sourceAudio: includeSourceAudio,
			sourceAudioGain,
			lookCss,
			imageLayers: renderImageLayers,
			drawingGroups,
			bitmaps: layerAssets.bitmaps,
			animPainters: layerAssets.painterFor,
			target: renderTarget,
			mediaTransform,
			// Punch-in zoom rides the media clock (source.currentTime), so the
			// same media-time windows the preview runs export 1:1 — no trim/rate
			// remap needed on this path (the recorder replays source time).
			mediaTransformAt: zoomWindows.length
				? (mediaTimeMs) =>
						composeZoomWithFraming(mediaTransform, zoomTransformAt(zoomWindows, mediaTimeMs))
				: undefined,
			// Frame-FX windows ride the media clock exactly like zooms — no remap
			// needed on this path (the recorder replays source time).
			fxWindows: fxWindows.length ? fxWindows : undefined,
			// Speed ramps ride the media clock too: renderVideoMeme drives the
			// video's playbackRate through the curve while recording.
			speedWindows: speedWindows.length ? speedWindows : undefined,
			// Expert timeline: the clip sequence replaces the trim window, so a
			// split/delete/reorder lands in the file instead of only the preview.
			clipWindows: exportClipWindows ?? undefined,
			trimStartSec: mediaKind === 'video' && !exportClipWindows ? trimStartSec : undefined,
			trimEndSec:
				mediaKind === 'video' && !exportClipWindows ? (trimEndSec ?? undefined) : undefined,
			playbackRate: mediaKind === 'video' ? playbackRate : undefined,
			onProgress: (p) => {
				progress = p.percent;
			}
		});
		return new File([blob], `meme-${Date.now()}.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`, {
			type: mimeType
		});
	}

	/** GIF export: paint decoded frames onto a canvas at creation speed, mix
	 * the synthesized SFX track into the MediaRecorder stream, and return the
	 * recorded video. Same recorder contract as renderVideoMeme. */
	async function exportGifMeme(): Promise<File> {
		const decoded = gif;
		if (!decoded) throw new Error('The GIF preview is still decoding');
		if (!canRenderVideoMeme()) {
			throw new Error('This browser cannot export animated memes — try Chrome/Edge');
		}
		const a = document.createElement('canvas');
		// Artboard (cover-fit) or the GIF's own frame — even dims, 1080 cap on
		// the source path like every meme export.
		const srcSize = { width: decoded.width, height: decoded.height };
		const size = artboardId === 'source' ? targetSize(srcSize) : renderTarget;
		a.width = Math.max(2, size.width - (size.width % 2));
		a.height = Math.max(2, size.height - (size.height % 2));
		// Export length: the GIF's own duration, or the creator's Length pick
		// (shorter trims the loop, longer repeats the GIF). Cue audio is built
		// on the same clock so sounds fire inside the exported window.
		const exportLengthSec = Math.max(pinnedLengthSec ?? decoded.duration, 0.2);
		track('rendering', 'Recording meme…', 0);
		// Synthesized + custom cue mix (if any cues exist) becomes the audio track.
		const cueTrack = await cueAudioTrack(exportLengthSec, sfxCues, libraryDecodeSound, musicBed);
		// Real-time single pass: paint each frame for its own duration. GIF
		// timestamps are wall-clock aligned so SFX cues stay in sync; the
		// base painter loops (mod duration) so a longer Length pick
		// repeats the GIF instead of freezing on its last frame.
		return recordMeme({
			canvas: a,
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			totalMs: exportLengthSec * 1000,
			signal: mineController?.signal,
			extraTracks: cueTrack ? [cueTrack] : [],
			unsupportedMessage: 'This browser cannot record animated memes',
			paint: (ctx, elapsedMs) => {
				ctx.fillStyle = '#000';
				ctx.fillRect(0, 0, a.width, a.height);
				// GIF clock for effect tracks: looped media time (a repeated GIF
				// re-fires zoom/fx windows each pass — preview + offline encoder
				// parity; raw elapsed would fire them exactly once).
				const loopMs =
					decoded.duration > 0 ? Math.round(elapsedMs % (decoded.duration * 1000)) : elapsedMs;
				paintMemeBase(ctx, a, {
					mediaKind,
					gif: decoded,
					stageImg,
					stageVideo,
					lookCss,
					mediaTransform: composeZoomWithFraming(
						mediaTransform,
						zoomTransformAt(zoomWindows, loopMs)
					),
					stageSeconds: (elapsedMs / 1000) % Math.max(decoded.duration, 0.01),
					fxWindows: fxWindows.length ? fxWindows : undefined,
					// FX ride the looped GIF clock — a longer Length pick repeats
					// the hit each pass (matching what the preview shows).
					fxAtMs: loopMs
				});
				paintImageOverlays(
					ctx,
					renderImageLayers,
					(src) => layerAssets.bitmaps.get(src) ?? null,
					a,
					elapsedMs,
					layerAssets.painterFor
				);
				paintDrawingGroups(ctx, drawingGroups, a, elapsedMs);
				paintAll(ctx, overlays, a, elapsedMs);
			},
			onProgress: (percent) => {
				progress = percent;
			}
		});
	}

	/** Static + SFX: real-time record a painted frame for as long as the cue
	 * sheet runs (+ padding), so the audio track carries the sound. */
	async function exportStaticVideoMeme(): Promise<File> {
		if (!stageImg) throw new Error('The preview is still loading');
		if (!canRenderVideoMeme()) {
			throw new Error('This browser cannot export sound memes — try Chrome/Edge');
		}
		const a = document.createElement('canvas');
		// Artboard (cover-fit) or the image's own frame, even dims, 1080 cap.
		const size = renderTarget;
		a.width = Math.max(2, size.width - (size.width % 2));
		a.height = Math.max(2, size.height - (size.height % 2));
		// Duration: last cue end + tail. A pinned Length overrides —
		// shorter drops late cues, longer holds the last frame in silence.
		// A motion-only still has no cues to time it, so it gets a real length
		// (0.5s would barely move); a pinned Length still wins over everything.
		const motionFloor = exportSettings.stillMotion !== 'none' ? STILL_MOTION_DURATION_SEC : 0;
		const durationSec = Math.max(
			pinnedLengthSec ?? Math.max(cueTrackDurationSec(sfxCues, cueLengthSec), motionFloor),
			0.5
		);
		track('rendering', 'Recording sound meme…', 0);
		const cueTrack = await cueAudioTrack(durationSec, sfxCues, libraryDecodeSound, musicBed);
		// Real-time pass: paint the static frame (look + image layers + timed
		// captions), then re-paint as the timeline advances so start/end
		// windows and cue-synced captions behave exactly like GIF export.
		return recordMeme({
			canvas: a,
			fps: exportSettings.fps,
			videoBitsPerSecond: exportSettings.videoBitsPerSecond,
			totalMs: durationSec * 1000,
			signal: mineController?.signal,
			extraTracks: cueTrack ? [cueTrack] : [],
			unsupportedMessage: 'This browser cannot record sound memes',
			paint: (ctx, elapsedMs) => {
				ctx.fillStyle = '#000';
				ctx.fillRect(0, 0, a.width, a.height);
				// Cover-fit (not stretch) — a mismatched artboard crops like the
				// stage preview instead of distorting the picture; the framing
				// (crop/zoom) rides the same rect.
				paintMemeBase(ctx, a, {
					mediaKind,
					gif,
					stageImg,
					stageVideo,
					lookCss,
					// The still's Ken Burns move rides on top of the creator's framing
					// and any zoom windows: base → windows → motion.
					mediaTransform: composeStillMotion(
						composeZoomWithFraming(mediaTransform, zoomTransformAt(zoomWindows, elapsedMs)),
						stillMotionAt(
							exportSettings.stillMotion,
							durationSec > 0 ? elapsedMs / (durationSec * 1000) : 0
						)
					),
					fxWindows: fxWindows.length ? fxWindows : undefined,
					fxAtMs: elapsedMs
				});
				paintImageOverlays(
					ctx,
					renderImageLayers,
					(src) => layerAssets.bitmaps.get(src) ?? null,
					a,
					elapsedMs,
					layerAssets.painterFor
				);
				paintDrawingGroups(ctx, drawingGroups, a, elapsedMs);
				paintAll(ctx, overlays, a, elapsedMs);
			},
			onProgress: (percent) => {
				progress = percent;
			}
		});
	}

	async function uploadRendered(rendered: File): Promise<UploadedMediaLike> {
		track('uploading', 'Uploading meme to BitOS…', 0);
		return media.uploadWithMirrors(rendered, {
			pubkey: me?.pk,
			purpose: destinations.length === 1 && destinations[0] === 'story' ? 'story' : 'note',
			signal: mineController?.signal,
			onPlan: ({ mirror }) => {
				if (mirror) track('uploading', 'Uploading to BitOS + Blossom…', 0);
			},
			onProgress: (p) => track('uploading', 'Uploading meme to BitOS…', p.percent),
			onMirrorProgress: (p) => track('uploading', 'Uploading Blossom fallback…', p.percent),
			onReplicaError: ({ server }) => {
				toasts.warning(`Blossom fallback unavailable at ${new URL(server).host}`);
			},
			onRetry: ({ attempt, delayMs }) => {
				toasts.info(`Upload hiccup — retrying in ${(delayMs / 1000).toFixed(1)}s`);
				track('uploading', `Retrying upload (attempt ${attempt})…`, 0);
			}
		});
	}

	type UploadedMediaLike = UploadedMedia;

	/** Upload the staged poster frame (once) — rides publish imeta as `thumb`. */
	async function posterThumbUrl(): Promise<string | undefined> {
		if (!posterBlob) return undefined;
		if (posterUploadedUrl) return posterUploadedUrl;
		track('uploading', 'Uploading poster…');
		const posterFile = new File([posterBlob], `poster-${Date.now()}.jpg`, {
			type: 'image/jpeg'
		});
		const uploaded = await media.uploadWithMirrors(posterFile, {
			pubkey: me?.pk,
			purpose: 'note',
			signal: mineController?.signal
		});
		posterUploadedUrl = uploaded.url;
		return uploaded.url;
	}

	async function publishBitz(uploaded: UploadedMediaLike): Promise<string> {
		const thumb = await posterThumbUrl();
		// §6.4 imeta enrichment: the exported FILE's duration (only when it's a
		// actually a video) + the average bitrate from the uploaded bytes.
		const durationSec = exportImetaDuration({
			uploadedKind: uploaded.kind,
			mediaKind,
			gifDuration: gif?.duration,
			exportFormat,
			pinnedLengthSec,
			cueRuntimeSec: sfxCues.length ? cueTrackDurationSec(sfxCues, cueLengthSec) : undefined,
			// Ramp-integrated length (mediaMsToExportMs) when ramps exist, else
			// the flat trim/rate math — imeta must match the exported file.
			exportDurationSec: speedWindows.length ? mediaSpanExportSec : exportDurationSec
		});
		const bitrate =
			durationSec && durationSec > 0.2 && uploaded.bytes > 0
				? (uploaded.bytes * 8) / durationSec
				: undefined;
		return feed.postBitz(
			{
				url: uploaded.url,
				kind: uploaded.kind as 'image' | 'video',
				mimeType: uploaded.mimeType,
				bytes: uploaded.bytes,
				sha256: uploaded.sha256,
				mirrors: uploaded.mirrors
			},
			{
				caption,
				// NIP-31: the creator's own description, else the derived one —
				// never the (usually blank) caption, which describes nothing when
				// the words are part of the picture.
				alt: normalizeAltText(altText) ?? altSuggestion,
				sensitive,
				portrait,
				duration: durationSec,
				bitrate,
				dim: mediaKind
					? `${renderTarget.width}x${renderTarget.height}`
					: meta
						? `${meta.width}x${meta.height}`
						: undefined,
				thumb,
				// Remix lineage rides the tags (remix + meme + attribution p) —
				// only when this project actually derives from a source meme.
				// Rights tags (S-013) always ride: license + optional credit.
				extraTags: [
					...(remixSource
						? remixTagsFor(remixSource, {
								overlays,
								sfxCues,
								...(lookId !== 'none' ? { lookId, lookIntensity } : {}),
								...(!isNeutralAdjust(adjust) ? { adjust } : {}),
								imageLayers,
								zoomWindows,
								fxWindows,
								speedWindows
							})
						: []),
					...rightsTagsFor(license, remixSource ? sourceCredit : ''),
					// AI-004 provenance — only when the creator says so.
					...(aiAssisted ? [aiAssistedTag()] : []),
					// Value-split manifest (CRE-008): rides only when the creator
					// built one and it validates to exactly 10,000 bps.
					...(splitRows.length && splitCheck.ok ? splitsTagsFor(splitRows) : [])
				],
				pow: showPow ? pow : 0,
				onPowProgress: (p) => (powProgress = p),
				signal: mineController?.signal
			}
		);
	}

	async function publishStory(uploaded: UploadedMediaLike): Promise<string> {
		// Sound-on-static exports as a video file — publish it with video imeta
		// (not as an image array) so clients stream it correctly.
		const asVideo = mediaKind === 'video' || (mediaKind === 'image' && sfxCues.length > 0);
		const thumb = await posterThumbUrl();
		return stories.publish(caption, asVideo ? undefined : [uploaded.url], undefined, {
			alt: normalizeAltText(altText) ?? altSuggestion,
			sensitive,
			video: asVideo
				? {
						url: uploaded.url,
						mime: uploaded.mimeType,
						bytes: uploaded.bytes,
						thumb,
						fallback: uploaded.mirrors?.map((mirror) => mirror.url)
					}
				: undefined
		});
	}

	/**
	 * A meme as a plain kind-1 note: the burned meme rides along as a standard
	 * attachment (imeta + url line) so every Nostr client renders it inline.
	 */
	async function publishNote(uploaded: UploadedMediaLike): Promise<string> {
		// Public notes use the same NIP-92 `thumb` metadata as Bitz/Stories, so
		// clients can show the creator-selected video poster before decoding it.
		const thumb = await posterThumbUrl();
		return feed.post(caption, {
			alt: normalizeAltText(altText) ?? altSuggestion,
			sensitive,
			attachments: [
				{
					url: uploaded.url,
					kind: uploaded.kind as 'image' | 'video',
					mimeType: uploaded.mimeType,
					bytes: uploaded.bytes,
					sha256: uploaded.sha256,
					thumb,
					mirrors: uploaded.mirrors
				}
			],
			pow: showPow ? pow : 0,
			onPowProgress: (p) => (powProgress = p),
			signal: mineController?.signal
		});
	}

	/** Export-to-file (user request): run the SAME render pipeline as a publish
	 *  (captions, layers, looks, sounds, trim, speed all burned in) but save the
	 *  result locally instead of posting — share it anywhere, keep it, or upload
	 *  to another platform. Nothing hits a relay. */
	async function exportFile(): Promise<void> {
		if (!file || busy) return;
		// An image meme with no cues exports as-is; everything else needs the
		// recorder stack, so gate on the same support flag as publishing.
		const needsRecorder = mediaKind === 'video' || !!gif || sfxCues.length > 0;
		if (needsRecorder && !canRenderVideoMeme()) {
			toasts.error('This browser can’t render animated memes — try Chrome/Edge');
			return;
		}
		if (mediaKind === 'video' && stageVideo) stageVideo.pause();
		const controller = new AbortController();
		mineController = controller;
		try {
			const rendered = await exportMeme();
			const url = URL.createObjectURL(rendered);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = rendered.name;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			// Give the download a beat to start before revoking the blob URL.
			setTimeout(() => URL.revokeObjectURL(url), 30_000);
			toasts.success(`Exported ${rendered.name} · ${humanBytes(rendered.size)}`);
		} catch (e) {
			const message = exportErrorMessage(e);
			if (/cancelled/i.test(message)) toasts.info('Export cancelled');
			else toasts.error(message);
		} finally {
			mineController = undefined;
			phase = 'idle';
			progressLabel = '';
			progress = 0;
		}
	}

	async function submit() {
		if (!canPost) return;
		const controller = new AbortController();
		mineController = controller;
		powProgress = null;
		// Enter a busy phase before the remix-lineage lookup. That lookup can
		// wait on relays, and the publish dialog needs to acknowledge the tap
		// immediately rather than appearing frozen until rendering begins.
		track('rendering', 'Preparing your public post…', 0);
		try {
			// @name → nostr:npub… so mentions notify (NIP-27) on every destination.
			caption = rewriteMentions(caption, captionMentions);
			if (mediaKind === 'video') stageVideo?.pause();
			// Lineage pre-flight (S-014): refuse to extend a cyclic/self-referential
			// chain — a malformed source would poison every remix downstream of it.
			// Unknown ancestors degrade to chain-ends and stay publishable.
			if (remixSource) {
				const result = await remixChainOf(
					[
						['remix', remixSource.eventId, ...(remixSource.relays ?? [])],
						['p', remixSource.pubkey]
					],
					(eventId, hintUrls) => lookupEventTags(eventId, hintUrls ?? [])
				);
				if (!result.ok && result.reason === 'cycle') {
					throw new Error('This remix chain loops — clear the remix source before publishing');
				}
			}
			const rendered = await exportMeme();
			const uploaded = await uploadRendered(rendered);
			track('publishing', 'Publishing to Nostr…');
			const eventIds = await Promise.all(
				destinations.map((destination) =>
					destination === 'story'
						? publishStory(uploaded)
						: destination === 'note'
							? publishNote(uploaded)
							: publishBitz(uploaded)
				)
			);
			const eventId = eventIds[0]!;
			powPrefs.remember(showPow ? pow : 0);
			powPrefs.rememberPanelVisibility(showPow);
			// Cache the caption's hashtags for one-tap reuse in the next post.
			recentHashtags.record(caption);
			toasts.push(
				destinations.length > 1
					? `Meme published to ${destinations.length} public places`
					: destinations[0] === 'story'
						? 'Meme story posted · lasts 24h'
						: destinations[0] === 'note'
							? 'Meme note posted · kind 1'
							: `Meme published · kind ${kindInfo?.kind}`,
				'success',
				6000,
				destinations.length === 1 && destinations[0] === 'note'
					? { label: 'View note', run: () => goto(`/note/${eventId}`) }
					: { label: 'View in Bitz', run: () => goto(`/bitz${bitzHashLink(eventId)}`) }
			);
			onposted(eventId);
			reset();
			draftWriter.clear();
			// Batch mode: keep the studio open and load the next queued GIF.
			if (batch.remaining > 0) {
				void stageNextQueued();
				toasts.info(`Next meme loaded — ${batch.remaining} left in queue`);
				return;
			}
			batch.clear();
			open = false;
		} catch (e) {
			const message = exportErrorMessage(e);
			if (/cancelled/i.test(message)) toasts.info('Meme export cancelled — nothing posted');
			else toasts.error(message);
		} finally {
			mineController = undefined;
			powProgress = null;
			phase = 'idle';
			progressLabel = '';
			progress = 0;
		}
	}

	function requestClose() {
		if (busy) {
			toasts.info('Still working on your meme — one moment…');
			return;
		}
		if (dirty) {
			draftWriter.flush();
			discardIntent = 'close';
			confirmDiscard = true;
			return;
		}
		reset();
	}

	/** What the discard dialog should do after wiping: `close` lands on the
	 *  start panel (the page NEVER blanks), `new` is the "Start over" action
	 *  (also stays). Both keep the page mounted — the route owns leaving. */
	let discardIntent = $state<'close' | 'new'>('close');
	let pendingNewTemplateId = $state<string | null>(null);

	/** Shared wipe: clears everything (media, captions, layers, sounds, remix
	 *  lineage, queue, draft) and lands on the start panel. */
	function startFresh() {
		const templateId = pendingNewTemplateId;
		pendingNewTemplateId = null;
		confirmDiscard = false;
		batch.clear();
		reset();
		draftWriter.clear();
		if (!templateId) return;
		const saved = memeTemplates.list.find((template) => template.id === templateId);
		if (!saved) {
			toasts.error('That saved template is no longer available');
			return;
		}
		overlays = memeTemplates.apply(saved);
		selectedId = overlays[0]?.id ?? null;
		preserveLayoutOnNextMedia = true;
		toasts.success(`New draft created from “${saved.label}” — choose media to continue`);
	}

	/** "Start over" — a functional reset/create-new from inside the editor
	 *  (remix included: wipes the lineage and any handoff leftovers). */
	function requestNew() {
		if (busy) {
			toasts.info('Still working on your meme — one moment…');
			return;
		}
		pendingNewTemplateId = null;
		if (dirty) {
			draftWriter.flush();
			discardIntent = 'new';
			confirmDiscard = true;
			return;
		}
		discardIntent = 'new';
		startFresh();
	}

	/** Start a fresh, editable composition from a saved caption layout. The
	 * current source and edits are intentionally cleared, just like Start over. */
	function newDraftFromSavedTemplate(id: string) {
		if (busy) return;
		if (!memeTemplates.list.some((template) => template.id === id)) return;
		pendingNewTemplateId = id;
		discardIntent = 'new';
		if (dirty) {
			draftWriter.flush();
			confirmDiscard = true;
			return;
		}
		startFresh();
	}

	function keepEditing() {
		pendingNewTemplateId = null;
		confirmDiscard = false;
	}

	function discard() {
		startFresh();
	}

	/** True while an editable surface owns keystrokes — the shortcut layer
	 *  must never fight typing (inputs, textareas, selects, contenteditable). */
	function isTypingTarget(target: EventTarget | null): boolean {
		return (
			target instanceof Element &&
			!!target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
		);
	}

	/** Nudge the playhead by `deltaSec` (keyboard arrows — no clock, no nudge). */
	function nudgePlayhead(deltaSec: number): void {
		if (!timelineActive) return;
		// Expert mode's clock is export time; the element's currentTime is
		// source time, so nudging from it would jump by the trim offset too.
		const base =
			mediaKind === 'video' && !expertTimeline
				? (stageVideo?.currentTime ?? stageSeconds)
				: stageSeconds;
		scrubPreview(base + deltaSec);
	}

	/** Current playhead on the clock the nudge keys read (source time in trim
	 *  mode, export time in expert mode). */
	function playheadClockSec(): number {
		return mediaKind === 'video' && !expertTimeline
			? (stageVideo?.currentTime ?? stageSeconds)
			: stageSeconds;
	}

	/**
	 * Frame-accurate transport (`,`/`.` and the timeline's step buttons).
	 * Snapping to the EXPORT grid is what makes a trim repeatable: a reaction
	 * face is one frame, and ±0.1s used to be three frames of error at 30fps.
	 */
	function stepPlayheadFrames(delta: number): void {
		if (!timelineActive) return;
		scrubPreview(stepFrames(playheadClockSec(), delta, exportSettings.fps));
	}

	/** Home/End: jump to the window start / end (standard NLE convention). */
	function jumpPlayheadToEdge(edge: 'start' | 'end'): void {
		if (!timelineActive) return;
		scrubPreview(edge === 'start' ? 0 : editorTimelineDurationSec);
	}

	/** Studio keyboard layer (both modes): Space = play/pause, ←/→ = nudge the
	 *  playhead (Shift = 10×) unless a caption/layer/drawing is selected, where
	 *  the arrows move THAT object and ⌫ deletes it (Escape deselects),
	 *  1–9 = audition + cue the nth synth sound at the playhead,
	 *  ⌘/Ctrl+Enter = publish. Keys stay inert while typing, while a
	 *  dialog/menu owns the screen, or mid-export. */
	function handleStudioShortcut(event: KeyboardEvent): void {
		if (!open || soundDialogOpen || popovers.active) return;
		// The crop editor owns the screen while open — Escape closes it and
		// every other key stays inert (no nudging the layer mid-crop).
		if (croppingLayerId) {
			if (event.key === 'Escape') {
				event.preventDefault();
				croppingLayerId = null;
			}
			return;
		}
		if (isTypingTarget(event.target)) return;
		// The eraser brush owns the stage while active: Escape leaves it, and
		// ⌫ steps back one stroke instead of deleting the whole layer.
		if (erasingLayerId) {
			if (event.key === 'Escape') {
				event.preventDefault();
				erasingLayerId = null;
				return;
			}
			if (event.key === 'Delete' || event.key === 'Backspace') {
				event.preventDefault();
				undoLayerErase(erasingLayerId);
				return;
			}
		}
		if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
			event.preventDefault();
			void submit();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
			event.preventDefault();
			if (event.shiftKey) redoProject();
			else undoProject();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
			event.preventDefault();
			redoProject();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
			event.preventDefault();
			duplicateSelection();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === 'c') {
			event.preventDefault();
			copySelectionStyle();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === 'v') {
			event.preventDefault();
			pasteSelectionStyle();
			return;
		}
		if ((event.key === 'Delete' || event.key === 'Backspace') && selectionCount > 1) {
			event.preventDefault();
			deleteSelectionGroup();
			return;
		}
		if (busy) return;
		// A multi-selection moves as ONE object, before the per-kind branches
		// below: otherwise a layer-primary group would nudge only its layer.
		// ⌥ stays with the layer z-order shortcut, which this helper excludes.
		const groupDelta = groupNudgeDelta(event.key, event.shiftKey, event.altKey, selectionCount);
		if (groupDelta) {
			event.preventDefault();
			nudgeSelection(groupDelta);
			return;
		}
		// Selected image layer: arrows nudge (Shift = 10×), ⌥/Alt+↑/↓ arranges
		// z-order, Delete/Backspace removes (mirrors the drawing shortcuts).
		if (selectedLayerId) {
			if (
				event.key === 'ArrowLeft' ||
				event.key === 'ArrowRight' ||
				event.key === 'ArrowUp' ||
				event.key === 'ArrowDown'
			) {
				if (event.altKey) {
					event.preventDefault();
					if (event.key === 'ArrowUp' || event.key === 'ArrowRight')
						arrangeLayer(selectedLayerId, 'up');
					else arrangeLayer(selectedLayerId, 'down');
					return;
				}
				event.preventDefault();
				const step = event.shiftKey ? 0.05 : 0.005;
				const layer = imageLayers.find((l) => l.id === selectedLayerId);
				if (layer) {
					patchLayer(layer.id, {
						x: clamp01(
							layer.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0)
						),
						y: clamp01(
							layer.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0)
						)
					});
				}
				return;
			}
			if (event.key === 'Delete' || event.key === 'Backspace') {
				event.preventDefault();
				removeLayer(selectedLayerId);
				return;
			}
		}
		// An explicitly selected drawing (marquee or the draw panel list) nudges
		// with the arrows — the ink moves as one, clamped to the frame.
		if (
			selectedDrawingGroupId &&
			(event.key === 'ArrowLeft' ||
				event.key === 'ArrowRight' ||
				event.key === 'ArrowUp' ||
				event.key === 'ArrowDown')
		) {
			event.preventDefault();
			const step = event.shiftKey ? 0.05 : 0.005;
			const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
			const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
			drawingGroups = drawingGroups.map((group) =>
				group.id === selectedDrawingGroupId ? translateDrawingGroup(group, dx, dy) : group
			);
			return;
		}
		if ((event.key === 'Delete' || event.key === 'Backspace') && selectedDrawingGroup) {
			event.preventDefault();
			removeDrawingGroup(selectedDrawingGroup.id);
			return;
		}
		if (event.key.toLowerCase() === 'x' && selectedDrawingGroup && timelineActive) {
			event.preventDefault();
			splitDrawingAtPlayhead();
			return;
		}
		// A selected caption owns the arrows and ⌫, exactly like image layers and
		// drawings: selection beats the playhead, and Escape hands it back.
		if (selectedId && selectionCount <= 1) {
			const delta = nudgeDeltaFor(event.key, event.shiftKey);
			if (delta) {
				event.preventDefault();
				const target = overlays.find((overlay) => overlay.id === selectedId);
				if (target) patchOverlay(selectedId, nudgeOverlay(target, delta));
				return;
			}
			if (event.key === 'Delete' || event.key === 'Backspace') {
				event.preventDefault();
				removeOverlay(selectedId);
				return;
			}
		}
		// Escape clears the stage selection so the arrows go back to the playhead.
		// The route's own Escape handler honours `defaultPrevented` for this.
		if (event.key === 'Escape') {
			if (selectedId || selectedLayerId || selectedDrawingGroupId) {
				event.preventDefault();
				selectedId = null;
				selectedLayerId = null;
				selectedDrawingGroupId = null;
				return;
			}
		}
		if (event.key === ' ') {
			// Space also activates a focused control — leave that to the browser.
			if (event.target instanceof Element && event.target.closest('button, a, [role="button"]'))
				return;
			event.preventDefault();
			togglePreview();
			return;
		}
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			const unit = event.shiftKey ? 1 : 0.1;
			nudgePlayhead(event.key === 'ArrowLeft' ? -unit : unit);
			return;
		}
		// Frame-accurate jog: `,` / `.` step one frame on the export grid,
		// ⇧ for ten (the same buttons sit in the timeline transport).
		if (event.key === ',' || event.key === '.') {
			event.preventDefault();
			const frames = (event.key === ',' ? -1 : 1) * (event.shiftKey ? 10 : 1);
			stepPlayheadFrames(frames);
			return;
		}
		if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			jumpPlayheadToEdge(event.key === 'Home' ? 'start' : 'end');
			return;
		}
		if (event.key === 'm' || event.key === 'M') {
			event.preventDefault();
			togglePreviewSound();
			return;
		}
		if (!mediaKind) return;
		const digit = Number(event.key);
		const sfx = digit >= 1 && digit <= 9 ? MEME_SFX_IDS[digit - 1] : undefined;
		if (sfx) {
			event.preventDefault();
			previewSfx(sfx);
			addSfxCue(sfx);
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (!open) return;
		if (confirmDiscard) {
			// Escape dismisses the discard modal; the route owns Escape-elsewhere
			// (back to the studio home).
			if (event.key === 'Escape') {
				event.preventDefault();
				confirmDiscard = false;
			}
			return;
		}
		handleStudioShortcut(event);
	}

	function clamp01(value: number): number {
		return Math.min(1, Math.max(0, value));
	}

	onMount(() => {
		// Deep link: /studio/create?panel=ai opens the Studio AI rail on desktop
		// (the mobile editor already reads the same `panel` query param).
		try {
			const panelParam = new URLSearchParams(window.location.search).get('panel');
			const tools: ToolId[] = [
				'templates',
				'drafts',
				'stickers',
				'image',
				'buddy',
				'look',
				'fx',
				'zoom',
				'speed',
				'draw',
				'ai'
			];
			if (panelParam && (tools as string[]).includes(panelParam)) {
				activeTool = panelParam as ToolId;
			}
		} catch {
			/* ignore malformed URLs */
		}
		// Toasts are top-anchored app-wide, but a full-page editor owns that band
		// with its surface tabs: drop notices below the 48px studio header while
		// this editor is mounted instead of letting them cover the tab bar.
		document.documentElement.style.setProperty('--toast-top', '3.5rem');
		/**
		 * Escape precedence. The studio page also listens for Escape and leaves
		 * the editor; both listeners sit on `window`, so whichever registered
		 * first wins — and the page's did. Claiming Escape in the CAPTURE phase
		 * marks it handled before the page's bubble listener runs, so Escape
		 * closes the thing the creator is looking at (discard prompt, crop,
		 * eraser, stage selection) and only leaves the studio when nothing
		 * owns it. The page honours `defaultPrevented`.
		 */
		const claimEscape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || !open) return;
			if (
				confirmDiscard ||
				croppingLayerId ||
				erasingLayerId ||
				selectedId ||
				selectedLayerId ||
				selectedDrawingGroupId
			) {
				event.preventDefault();
			}
		};
		window.addEventListener('keydown', claimEscape, true);

		// Stage zoom preference (per device) — tolerant parse, snapped to a step.
		try {
			if (localStorage.getItem(CROP_GUIDES_KEY) === '1') showCropGuides = true;
		} catch {
			/* ignore */
		}
		try {
			const saved = Number(localStorage.getItem(STAGE_ZOOM_KEY));
			if (STAGE_ZOOM_STEPS.some((z) => Math.abs(z - saved) < 0.001)) stageZoom = saved;
		} catch {
			/* ignore */
		}
		// Artboard preference (per device).
		try {
			const saved = localStorage.getItem(ARTBOARD_KEY) as ArtboardId | null;
			if (saved && ARTBOARDS.some((a) => a.id === saved)) artboardId = saved;
		} catch {
			/* ignore */
		}
		// Drawing colors are a lightweight per-device preference. Keep only valid
		// swatches so an old or manually edited value cannot affect the canvas.
		try {
			const saved = JSON.parse(localStorage.getItem(DRAWING_RECENT_COLORS_KEY) ?? '[]');
			if (Array.isArray(saved)) {
				drawingRecentColors = saved
					.filter(
						(color): color is string => typeof color === 'string' && DRAWING_COLOR.test(color)
					)
					.map((color) => color.toLowerCase())
					.filter((color, index, colors) => colors.indexOf(color) === index)
					.slice(0, 8);
			}
		} catch {
			/* ignore malformed or unavailable storage */
		}
		// Draft recovery (plan F-010): restore work-in-progress after a crash,
		// refresh or accidental close. Runs once per component lifetime.
		const draft = readMemeDraft();
		// An explicit studio handoff owns the initial canvas. In particular, the
		// async draft-media decode can finish after a Bitz remix fetch and replace
		// its source/layout, making Remix appear to restore an unrelated draft.
		// Slots and templates are likewise intentional starts, not recovery.
		if (draft && !file && !remixHandoff && !slotHandoff && !templateHandoff) {
			let restored = false;
			void draftMediaFile(draft).then((media) => {
				if (media) {
					file = media.file;
					previewUrl = media.previewUrl;
					mediaKind = media.file.type.startsWith('video/')
						? ('video' as const)
						: ('image' as const);
					restored = true;
				}
				overlays = draftOverlays(draft);
				sfxCues = draftSfxCues(draft);
				imageLayers = draftImageLayers(draft);
				drawingGroups = draftDrawingGroups(draft);
				fxWindows = normalizeFxWindows(draft.fxWindows);
				speedWindows = normalizeSpeedWindows(draft.speedWindows);
				zoomWindows = normalizeZoomWindows(draft.zoomWindows);
				pinnedLengthSec =
					typeof draft.pinnedLengthSec === 'number' && draft.pinnedLengthSec > 0
						? draft.pinnedLengthSec
						: null;
				selectedDrawingGroupId = drawingGroups[0]?.id ?? null;
				for (const layer of imageLayers) {
					void cacheLayerBitmap(layer.src);
					void layerAssets.cacheGif(layer.src);
				}
				trimStartSec = Math.max(0, draft.trimStartSec ?? 0);
				trimEndSec = draft.trimEndSec ?? null;
				// Expert cut sequence: without this a refresh silently reverted the
				// project to one contiguous window.
				const draftClips = Array.isArray(draft.clips)
					? draft.clips
							.map((raw) => {
								if (!raw || typeof raw !== 'object') return null;
								const row = raw as {
									id?: unknown;
									startSec?: unknown;
									endSec?: unknown;
									freezeSec?: unknown;
									dipSec?: unknown;
									dipTo?: unknown;
									dissolveSec?: unknown;
								};
								const clip = makeVideoClip(
									Number(row.startSec),
									Number(row.endSec),
									Number(row.freezeSec),
									{ sec: row.dipSec, to: row.dipTo, dissolve: row.dissolveSec }
								);
								if (clip && typeof row.id === 'string' && row.id.trim())
									clip.id = row.id.slice(0, 64);
								return clip;
							})
							.filter((clip): clip is VideoClip => !!clip)
							.slice(0, 32)
					: [];
				if (draftClips.length) {
					videoClips = draftClips;
					expertTimeline = draft.expertTimeline !== false;
					selectedClipId = videoClips[0]?.id ?? null;
				}
				// A restored trim window can exclude the default 0s playhead.
				clampPlayheadToTrimWindow();
				playbackRate = Math.min(2, Math.max(0.5, draft.playbackRate ?? 1));
				selectedId =
					draft.selectedId && overlays.some((o) => o.id === draft.selectedId)
						? draft.selectedId
						: (overlays[0]?.id ?? null);
				caption = draft.caption;
				altText = normalizeAltText(draft.altText) ?? '';
				sensitive = draft.sensitive;
				destinations = draft.destinations?.length ? [...draft.destinations] : [draft.destination];
				lookId = memeLookOf(draft.lookId);
				lookIntensity = memeLookIntensityOf(draft.lookIntensity);
				adjust = normalizeAdjust(draft.adjust);
				musicSoundId = draft.musicSoundId?.trim() ? draft.musicSoundId : null;
				musicGain = normalizeBedGain(draft.musicGain);
				musicLoop = draft.musicLoop !== false;
				if (draft.mediaTransform) {
					mediaZoom = Math.min(4, Math.max(1, draft.mediaTransform.scale || 1));
					mediaPanX = Math.min(1, Math.max(-1, draft.mediaTransform.x || 0));
					mediaPanY = Math.min(1, Math.max(-1, draft.mediaTransform.y || 0));
				}
				if (
					restored ||
					overlays.length > 0 ||
					imageLayers.length > 0 ||
					drawingGroups.length > 0 ||
					sfxCues.length > 0 ||
					fxWindows.length > 0 ||
					speedWindows.length > 0 ||
					zoomWindows.length > 0 ||
					caption.trim()
				) {
					toasts.info('Draft restored — welcome back', 4000);
				}
			});
		}

		return () => {
			window.removeEventListener('keydown', claimEscape, true);
			document.documentElement.style.removeProperty('--toast-top');
			stopPerformanceRecording();
			revokePreview();
			mineController?.abort();
		};
	});

	// Autosave: every mutation of user-visible work rewrites the debounced draft.
	const draftWriter = createMemeDraftWriter();
	$effect(() => {
		// Track every editable field…
		void overlays;
		void caption;
		void altText;
		void sensitive;
		void destinations;
		void selectedId;
		void sfxCues;
		void imageLayers;
		void drawingGroups;
		void trimStartSec;
		void trimEndSec;
		void playbackRate;
		void lookId;
		void mediaZoom;
		void mediaPanX;
		void mediaPanY;
		void fxWindows;
		void speedWindows;
		void zoomWindows;
		void pinnedLengthSec;
		if (!dirty) return; // nothing worth saving

		// Snapshot synchronously; serialize the media bytes untracked so a slow
		// encode never keeps the effect re-running or blocks the UI thread.
		const snapshot = {
			overlays,
			sfxCues,
			imageLayers,
			drawingGroups,
			trimStartSec,
			trimEndSec,
			playbackRate,
			caption,
			altText,
			sensitive,
			destinations,
			selectedId,
			lookId,
			lookIntensity,
			adjust,
			musicSoundId,
			musicGain,
			musicLoop,
			framing: { scale: mediaZoom, x: mediaPanX, y: mediaPanY },
			fxWindows,
			speedWindows,
			zoomWindows,
			pinnedLengthSec,
			videoClips: expertTimeline && videoClips.length ? videoClips.map((c) => ({ ...c })) : null,
			expertTimeline,
			pendingFile: file
		};
		queueMicrotask(() => {
			void (async () => {
				const media = snapshot.pendingFile ? await mediaToDraftDataUrl(snapshot.pendingFile) : null;
				// Media may have changed while encoding — the debounced writer only
				// keeps the latest write, so a second pass would be redundant.
				draftWriter.write({
					media,
					overlays: snapshot.overlays,
					caption: snapshot.caption,
					altText: normalizeAltText(snapshot.altText),
					sensitive: snapshot.sensitive,
					destination: snapshot.destinations[0] ?? 'bitz',
					destinations: snapshot.destinations,
					selectedId: snapshot.selectedId,
					lookId: snapshot.lookId,
					lookIntensity: snapshot.lookIntensity,
					adjust: snapshot.adjust,
					musicSoundId: snapshot.musicSoundId ?? undefined,
					musicGain: snapshot.musicGain,
					musicLoop: snapshot.musicLoop,
					sfxCues: snapshot.sfxCues,
					imageLayers: snapshot.imageLayers,
					drawingGroups: snapshot.drawingGroups,
					fxWindows: snapshot.fxWindows,
					speedWindows: snapshot.speedWindows,
					zoomWindows: snapshot.zoomWindows,
					pinnedLengthSec: snapshot.pinnedLengthSec,
					...(snapshot.videoClips
						? { clips: snapshot.videoClips, expertTimeline: snapshot.expertTimeline }
						: {}),
					trimStartSec: snapshot.trimStartSec,
					trimEndSec: snapshot.trimEndSec,
					playbackRate: snapshot.playbackRate,
					...(snapshot.framing.scale !== 1 || snapshot.framing.x !== 0 || snapshot.framing.y !== 0
						? { mediaTransform: snapshot.framing }
						: {})
				});
			})();
		});
	});
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div class="h-full">
		<div
			class="surface-card relative z-10 flex h-full w-full max-w-none flex-col overflow-hidden rounded-none border-0 shadow-none"
		>
			<MemeBatchQueueBar
				items={batch.remainingItems}
				startIndex={batch.index}
				peekLabel={batch.peekLabel}
				{busy}
				staging={gifStageBusy}
				onCaption={(id, value) => batch.setCaption(id, value)}
				onSkip={() => void stageNextQueued()}
				onClear={() => batch.clear()}
			/>
			<div class="flex min-h-0 flex-1 flex-col">
				{#if !file}
					<MemeStudioEmptyState
						remixing={!!remixSource || remixLoading}
						remixLabel={remixLoading ? remixLoadLabel : remixLabel}
						{remixLoading}
						staging={gifStageBusy}
						loadPercent={remixLoading ? remixLoadPercent : gifStageBusy ? stageLoadPercent : 0}
						{busy}
						gifPickerId={gifPickerMenuId}
						blankPickerId={blankMenuId}
						sourceLibraryId={startLibMenuId}
						bind:showUrl={showGifUrlForm}
						bind:url={gifUrl}
						urlBusy={gifUrlBusy}
						onChooseMedia={() => fileInput?.click()}
						onChooseFormat={pickMediaAs}
						onDropFile={acceptFile}
						onPickGif={pickGifForStage}
						onPickGifs={pickGifsForStage}
						onBlank={startBlank}
						onSubmitUrl={importGifFromUrl}
						onOpenSource={(source) => void loadSourceFromUrl(source.url, source.label)}
						onAddSourceLayer={(source) =>
							void addImageLayer({ url: source.url }, undefined, {
								atMs: timelineActive ? stageMediaMs() : undefined
							})}
						onOpenSoundStudio={() => (soundDialogOpen = true)}
					/>
				{:else}
					<!-- Panes as snippets — one markup source, two layouts: the dialog grid
					     (composer dialog) and the full-page pro studio (tools · stage ·
					     inspector + a pinned timeline bar). -->
					{#snippet stagePane()}
						<!-- WYSIWYG stage: fills the center pane on the full page (scaled
					     by the zoom control — overlay coords are normalized to the stage
					     box, so zoom never disturbs them), fixed 260px in the dialog.
					     The width calc uses the ARTBOARD ratio (was hardcoded 9:16). -->
						<div class="mx-auto flex h-full min-h-0 w-full max-w-[720px] flex-col">
							<div class="flex shrink-0 items-center justify-between gap-2 pb-1.5">
								<p
									class="text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
								>
									Preview — drag captions
								</p>
								<div class="flex items-center gap-1">
									<!-- Crop guides: shows which edges a 4:5 feed or square
									     preview re-frames away. Preview-only. -->
									<button
										type="button"
										onclick={toggleCropGuides}
										aria-pressed={showCropGuides}
										aria-label={captionsOutsideFeed
											? `Show crop guides — ${captionsOutsideFeed} caption${captionsOutsideFeed === 1 ? '' : 's'} outside the 4:5 feed crop`
											: 'Show crop guides'}
										title={captionsOutsideFeed
											? `${captionsOutsideFeed} caption${captionsOutsideFeed === 1 ? '' : 's'} would be cut in a 4:5 feed crop`
											: 'Show what a feed (4:5) and square (1:1) crop keep'}
										class="relative grid size-6 place-items-center rounded-full transition {showCropGuides
											? 'bg-[var(--tone-info-bg)] text-[var(--tone-info-text)]'
											: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'}"
									>
										<Icon name="i-lucide-crop" class="size-3.5" />
										{#if captionsOutsideFeed}
											<span
												class="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-[var(--tone-warning-text)]"
												aria-hidden="true"
											></span>
										{/if}
									</button>
									<div class="flex items-center gap-0.5" role="group" aria-label="Undo and redo">
										<button
											type="button"
											onclick={undoProject}
											disabled={historyIndex <= 0}
											aria-label="Undo"
											title="Undo (⌘Z)"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-30"
										>
											<Icon name="i-lucide-undo-2" class="size-3.5" />
										</button>
										<button
											type="button"
											onclick={redoProject}
											disabled={historyIndex >= projectHistory.length - 1}
											aria-label="Redo"
											title="Redo (⇧⌘Z)"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-30"
										>
											<Icon name="i-lucide-redo-2" class="size-3.5" />
										</button>
									</div>
									<!-- Canvas-size zoom (full layout): fit ↔ 150% for detail work.
									     The % readout doubles as a reset-to-fit button. -->
									<div class="flex items-center gap-0.5" role="group" aria-label="Stage zoom">
										<button
											type="button"
											onclick={() => zoomStage(-1)}
											disabled={stageZoom <= STAGE_ZOOM_STEPS[0] + 0.001}
											aria-label="Zoom out stage"
											title="Zoom out the preview canvas"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-30"
										>
											<Icon name="i-lucide-zoom-out" class="size-3.5" />
										</button>
										<button
											type="button"
											onclick={() => setStageZoom(1)}
											disabled={Math.abs(stageZoom - 1) < 0.001}
											title="Reset zoom to fit"
											class="min-w-11 rounded-full px-1 font-mono text-[10px] font-bold text-[var(--ui-text-muted)] tabular-nums transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-60"
										>
											{Math.round(stageZoom * 100)}%
										</button>
										<button
											type="button"
											onclick={() => zoomStage(1)}
											disabled={stageZoom >= STAGE_ZOOM_STEPS[STAGE_ZOOM_STEPS.length - 1] - 0.001}
											aria-label="Zoom in stage"
											title="Zoom in the preview canvas — pan by scrolling the stage"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-30"
										>
											<Icon name="i-lucide-zoom-in" class="size-3.5" />
										</button>
									</div>
								</div>
							</div>
							<!-- Keep the canvas at its readable artboard size while the
							     preview header and source toolbar use the full center pane. -->
							{#if selectionCount > 0 && !drawActive}
								<div
									class="mb-1.5 flex shrink-0 items-center gap-1 rounded-xl border border-warm-500/35 bg-warm-500/10 px-2 py-1"
								>
									<span class="text-[11px] font-bold text-[var(--ui-text)]">
										{selectionCount} selected
									</span>
									<span class="flex-1"></span>
									{#if selectionHasStyled}
										<button
											type="button"
											onclick={copySelectionStyle}
											title="Copy style (⌥⌘C)"
											aria-label="Copy style"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--brand-text)]"
										>
											<Icon name="i-lucide-paintbrush" class="size-3.5" />
										</button>
										<button
											type="button"
											onclick={pasteSelectionStyle}
											disabled={!copiedStyle}
											title="Paste style (⌥⌘V)"
											aria-label="Paste style"
											class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--brand-text)] disabled:opacity-30"
										>
											<Icon name="i-lucide-paint-bucket" class="size-3.5" />
										</button>
									{/if}
									<button
										type="button"
										onclick={duplicateSelectionGroup}
										title="Duplicate the selection"
										aria-label="Duplicate selection"
										class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--brand-text)]"
									>
										<Icon name="i-lucide-copy-plus" class="size-3.5" />
									</button>
									<button
										type="button"
										onclick={deleteSelectionGroup}
										title="Delete the selection (⌫)"
										aria-label="Delete selection"
										class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--tone-error-text)]"
									>
										<Icon name="i-lucide-trash-2" class="size-3.5" />
									</button>
									<button
										type="button"
										onclick={clearStageSelection}
										title="Deselect"
										aria-label="Deselect"
										class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--ui-text)]"
									>
										<Icon name="i-lucide-x" class="size-3.5" />
									</button>
								</div>
							{/if}
							<div class="flex min-h-0 flex-1 items-center justify-center overflow-auto py-2">
								<div
									class="mx-auto shrink-0"
									style={`width:calc(min(430px, (100dvh - 17.5rem) * ${stageRatio}) * ${stageZoom})`}
								>
									<div
										bind:this={stageBox}
										role="application"
										aria-label="Meme preview — drag captions to position them"
										class="relative max-h-full touch-none overflow-hidden rounded-2xl border border-[var(--ui-border-muted)] bg-black select-none"
										style="aspect-ratio:{stageAspect};"
										onpointerdown={startMarquee}
										onpointermove={onStagePointerMove}
										onpointerup={endStagePointer}
										onpointercancel={endStagePointer}
									>
										<!-- Eraser brush bar: brush size + stroke undo, floating over
										     the image being painted. `data-stage-object` keeps its
										     clicks from starting a marquee. -->
										{#if erasingLayer}
											<div
												data-stage-object="erase-tools"
												class="absolute top-2 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-warm-500/40 bg-black/80 px-2.5 py-1.5 text-white shadow-lg backdrop-blur"
											>
												<Icon name="i-lucide-eraser" class="size-3.5 shrink-0 text-warm-400" />
												<input
													type="range"
													min="1"
													max="30"
													step="1"
													bind:value={eraseBrushPct}
													aria-label="Eraser brush size"
													title="Brush size"
													class="w-14 accent-warm-500"
												/>
												<span class="w-6 text-right font-mono text-[9px] text-white/60"
													>{eraseBrushPct}%</span
												>
												<button
													type="button"
													disabled={!erasingLayer.erase?.length}
													onclick={() => undoLayerErase(erasingLayer.id)}
													title="Undo the last stroke (⌫)"
													class="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
												>
													Undo
												</button>
												<button
													type="button"
													disabled={!erasingLayer.erase?.length}
													onclick={() => clearLayerErase(erasingLayer.id)}
													title="Remove every erased stroke"
													class="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
												>
													Clear
												</button>
												<button
													type="button"
													onclick={stopLayerErase}
													title="Leave the eraser (Esc)"
													class="rounded-full bg-[var(--brand-fill)] px-2 py-0.5 text-[9.5px] font-bold text-white transition hover:bg-warm-600"
												>
													Done
												</button>
											</div>
										{/if}
										<!-- Center guides: only while a caption/layer is snapped. -->
										{#if stageSnap.x || stageSnap.y}
											<div class="pointer-events-none absolute inset-0 z-40">
												{#if stageSnap.y}
													<span
														class="absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-warm-500/80 shadow-[0_0_4px_rgba(0,0,0,0.5)]"
													></span>
												{/if}
												{#if stageSnap.x}
													<span
														class="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-warm-500/80 shadow-[0_0_4px_rgba(0,0,0,0.5)]"
													></span>
												{/if}
											</div>
										{/if}
										{#if mediaKind === 'video'}
											<!-- Dissolve: the outgoing clip's tail sits UNDER the live frame
											     and fades out as the incoming one ramps in — the same
											     composite the recorder paints. -->
											{#if stageDissolve}
												<video
													src={previewUrl}
													bind:this={stageTailVideo}
													muted
													playsinline
													preload="auto"
													class="pointer-events-none absolute object-cover"
													style="{mediaFrame
														? `left:${mediaFrame.left}%; top:${mediaFrame.top}%; width:${mediaFrame.width}%; height:${mediaFrame.height}%;`
														: ''} filter:{previewMediaFilterCss}; transform:{previewMediaBoxCss}; opacity:{1 -
														stageDissolve.coverage};"
													aria-hidden="true"
												></video>
											{/if}
											<!-- The media box is the EXACT coverRect the export draws
									     (artboard cover-fit + crop/zoom framing) — WYSIWYG. -->
											<video
												src={previewUrl}
												bind:this={stageVideo}
												crossOrigin="anonymous"
												class="absolute object-cover"
												style={mediaFrame
													? `left:${mediaFrame.left}%; top:${mediaFrame.top}%; width:${mediaFrame.width}%; height:${mediaFrame.height}%; filter:${previewMediaFilterCss}; transform:${previewMediaBoxCss};`
													: `filter:${previewMediaFilterCss}; transform:${previewMediaBoxCss};`}
												autoplay
												muted
												loop
												playsinline
												aria-label="Meme video preview"
												onplay={() => (previewPlaying = true)}
												onpause={() => (previewPlaying = false)}
												onloadedmetadata={onVideoMetadata}
												ondurationchange={(e) => {
													// Browser-recorded webm clips report duration=Infinity at
													// loadedmetadata and resolve it later — adopt it when it lands.
													const v = e.currentTarget as HTMLVideoElement;
													if (
														v.videoWidth &&
														Number.isFinite(v.duration) &&
														v.duration !== meta?.duration
													) {
														meta = {
															width: v.videoWidth,
															height: v.videoHeight,
															duration: v.duration
														};
													}
												}}
												ontimeupdate={(e) => {
													const video = e.currentTarget as HTMLVideoElement;
													const now = video.currentTime;
													if (expertTimeline && videoClips.length) {
														// Expert mode plays a *concatenation*. The playhead is export
														// time, so map the source clock back through the clips; a source
														// second deleted by the cut jumps to the next clip instead of
														// freezing the playhead until raw playback catches up.
														const inside = videoClips.find(
															(c) => now >= c.startSec - 0.001 && now < c.endSec - 0.001
														);
														if (!inside) {
															// Only walk the cut while it is actually playing. A
															// programmatic seek fires transient timeupdates as it
															// passes deleted ranges — jumping there would abort the
															// seek and stall the preview on a clip edge.
															if (video.seeking || video.paused) {
																stageSeconds = timelineTimeAt(videoClips, now);
																return;
															}
															// Advance in LIST order: the expert timeline can be
															// reordered, so "the next clip by source time" is not
															// necessarily what plays next (and looping back to
															// clips[0] stalled on the first clip's end).
															const at = clipIndexAtTimeline(videoClips, stageSeconds);
															const next = videoClips[at + 1] ?? videoClips[0]!;
															video.currentTime = next.startSec;
															stageSeconds = timelineTimeAt(videoClips, next.startSec);
															return;
														}
														stageSeconds = timelineTimeAt(videoClips, now);
														return;
													}
													const end = trimEndSec ?? meta?.duration ?? 0;
													if (end > trimStartSec && now >= end) {
														// Loop the selected edit window rather than the whole source.
														video.currentTime = trimStartSec;
														stageSeconds = trimStartSec;
														return;
													}
													stageSeconds = now;
												}}
											>
												<track kind="captions" />
											</video>
										{:else if gif}
											<!-- Animated GIF: canvas preview on the stage clock so overlay
								     timing windows + SFX cues render exactly like the export. -->
											<canvas
												bind:this={gifStageCanvas}
												class="absolute inset-0 size-full"
												style="filter:{lookCss};"
												aria-label="Animated GIF preview"
											></canvas>
										{:else}
											<img
												src={previewUrl}
												alt="Meme preview"
												bind:this={stageImg}
												crossOrigin="anonymous"
												class="absolute object-cover"
												style={mediaFrame
													? `left:${mediaFrame.left}%; top:${mediaFrame.top}%; width:${mediaFrame.width}%; height:${mediaFrame.height}%; filter:${previewMediaFilterCss}; transform:${previewMediaBoxCss};`
													: `filter:${previewMediaFilterCss}; transform:${previewMediaBoxCss};`}
												onload={onImageLoad}
											/>
										{/if}
										{#if remixLoading}
											<!-- The source type is unknown until its bytes finish loading, so this
											     must sit outside the video/image branch. -->
											<div
												class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80 backdrop-blur-sm"
												role="status"
												aria-live="polite"
											>
												<Icon
													name="i-lucide-wand-sparkles"
													class="size-8 animate-pulse text-warm-400"
												/>
												<p class="px-6 text-center text-[13px] font-semibold text-white">
													Loading “{remixLoadLabel}” to remix…
												</p>
												<div
													class="h-1.5 w-40 overflow-hidden rounded-full bg-white/15"
													aria-hidden="true"
												>
													<div
														class="h-full rounded-full bg-warm-400 transition-[width] duration-200"
														style="width:{remixLoadPercent > 0 ? remixLoadPercent : 12}%"
													></div>
												</div>
												<p class="text-[11px] font-medium text-white/60">
													{remixLoadPercent > 0 ? `${remixLoadPercent}%` : 'Connecting…'}
												</p>
											</div>
										{/if}
										{#if gifStageBusy && stageLoadPercent > 0}
											<!-- Base-media loads (URL paste / GIF pick / library open):
											     byte-level progress over the stage, not a dead spinner. -->
											<div
												class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80 backdrop-blur-sm"
												role="status"
												aria-live="polite"
											>
												<Icon name="i-lucide-film" class="size-8 animate-pulse text-warm-400" />
												<p class="px-6 text-center text-[13px] font-semibold text-white">
													Loading {stageLoadLabel}…
												</p>
												<div
													class="h-1.5 w-40 overflow-hidden rounded-full bg-white/15"
													aria-hidden="true"
												>
													<div
														class="h-full rounded-full bg-warm-400 transition-[width] duration-200"
														style="width:{stageLoadPercent}%"
													></div>
												</div>
												<p class="text-[11px] font-medium text-white/60">
													{stageLoadPercent}%
												</p>
											</div>
										{/if}
										<!-- Frame-FX overlay mirror (flash/color/strobe/vignette/spotlight
			     paint as a translucent layer over the media box — the same values
			     paintFxFrame burns into exports). -->
										{#if previewFx.overlayBackground}
											<div
												class="pointer-events-none absolute inset-0 z-10"
												style="background:{previewFx.overlayBackground}; opacity:{previewFx.overlayOpacity ??
													0};"
												aria-hidden="true"
											></div>
										{/if}
										<MemeDrawingSurface
											active={drawActive && !busy}
											groups={drawingGroups}
											tool={drawingTool}
											color={drawingColor}
											width={drawingWidth}
											opacity={drawingOpacity}
											atMs={timelineActive ? stageMediaMs() : undefined}
											pressureEnabled={drawingPressureEnabled}
											{drawWithFinger}
											smoothing={drawingSmoothing}
											onAddStroke={addDrawingStroke}
										/>

										<!-- Marquee selection rectangle (pointer-events-none). -->
										{#if marquee}
											<div
												class="pointer-events-none absolute z-30 rounded-sm border border-warm-500/80 bg-warm-500/10"
												style="left:{Math.min(marquee.x0, marquee.x1) * 100}%; top:{Math.min(
													marquee.y0,
													marquee.y1
												) * 100}%; width:{Math.abs(marquee.x1 - marquee.x0) *
													100}%; height:{Math.abs(marquee.y1 - marquee.y0) * 100}%;"
											></div>
										{/if}

										<!-- Ink box of the selected drawing — drawings have no DOM
										     node of their own, so this is their selection cue. -->
										{#if selectedDrawingOutline && !drawActive}
											<div
												class="pointer-events-none absolute z-30 rounded-sm border border-dashed border-warm-500/70"
												style="left:{selectedDrawingOutline.minX *
													100}%; top:{selectedDrawingOutline.minY *
													100}%; width:{(selectedDrawingOutline.maxX -
													selectedDrawingOutline.minX) *
													100}%; height:{(selectedDrawingOutline.maxY -
													selectedDrawingOutline.minY) *
													100}%;"
											></div>
										{/if}

										<!-- Crop guides: the centred 4:5 and 1:1 windows a
										     feed re-frames to. Pointer-transparent and
										     DOM-only, so they never reach the export. -->
										{#if showCropGuides && file}
											<div class="pointer-events-none absolute inset-0 z-[5]" aria-hidden="true">
												{#each cropGuides as guide (guide.id)}
													<div
														class="absolute border border-dashed border-white/75"
														style="left:{guide.left * 100}%; top:{guide.top *
															100}%; width:{guide.width * 100}%; height:{guide.height *
															100}%; box-shadow: 0 0 0 9999px rgba(0,0,0,0.28);"
													>
														<span
															class="absolute -top-4 left-1 rounded-sm bg-black/70 px-1 py-px text-[9px] font-bold text-white"
															>{guide.label}</span
														>
													</div>
												{/each}
											</div>
										{/if}

										<!-- Live draggable overlay previews (video overlays honor
							     their timing windows via the stage clock above). -->
										{#each overlays as overlay, i (overlay.id)}
											{@const visible =
												(mediaKind !== 'video' && !gif) ||
												(overlay.startMs === undefined && overlay.endMs === undefined) ||
												overlayVisibleAt(overlay, stageMediaMs())}
											{@const captionText = overlay.caps
												? overlay.text.toUpperCase()
												: overlay.text}
											{#if visible}
												<button
													type="button"
													data-stage-object="overlay"
													onpointerdown={(e) => onOverlayPointerDown(e, overlay)}
													class="absolute max-w-[94%] cursor-grab rounded-md px-1 leading-[1.12] font-bold whitespace-pre-wrap {isSelectedRef(
														'overlay',
														overlay.id
													)
														? 'bg-warm-500/15 ring-1 ring-warm-500/60'
														: 'hover:bg-white/5'}"
													style={overlayCss(overlay)}
													aria-label={`Caption ${i + 1}: ${overlay.text}`}
												>
													{#if overlay.karaoke}
														<MemeKaraokeText {overlay} text={captionText} atMs={stageMediaMs()} />
													{:else}
														{captionText}
													{/if}
												</button>
											{/if}
										{/each}

										<!-- AI proposal preview: ghost captions from an unapplied
										     suggestion. Pointer-events off, never exported. -->
										{#each aiPreviewOverlays as overlay (overlay.id)}
											<div
												class="pointer-events-none absolute max-w-[94%] rounded-md border-2 border-dashed border-warm-500/70 px-1 leading-[1.12] font-bold whitespace-pre-wrap opacity-85"
												style={overlayCss(overlay)}
											>
												{overlay.caps ? overlay.text.toUpperCase() : overlay.text}
											</div>
										{/each}

										<!-- Live image layers: movable + resizable via the shared
							     stage pointer plumbing. Bitmap shows once decoded;
							     unresolved srcs sit as a dashed placeholder. -->
										{#each renderImageLayers as layer, li (layer.id)}
											{@const layerOn =
												(mediaKind !== 'video' && !gif) ||
												(layer.startMs === undefined && layer.endMs === undefined) ||
												imageOverlayVisibleAt(layer, stageMediaMs())}
											{#if layerOn}
												<!-- Effects mirror paintImageOverlays exactly: center-anchored
										     rotate + mirror flips, opacity, per-layer look (CSS filter
										     both places = WYSIWYG). -->
												<div
													role="button"
													tabindex="-1"
													data-stage-object="layer"
													onpointerdown={(e) => onLayerPointerDown(e, layer)}
													class="absolute flex cursor-grab items-center justify-center {isSelectedRef(
														'layer',
														layer.id
													)
														? 'ring-2 ring-warm-500/80'
														: 'hover:ring-1 hover:ring-white/40'}"
													style="left:{layer.x * 100}%; top:{layer.y * 100}%; height:{layer.size *
														100}%; aspect-ratio:{layer.aspect}; transform:translate(-50%, -50%) {layerMotionCss(
														layer.motionId ?? 'none',
														timelineActive && mediaKind === 'video' ? stageMediaMs() : motionTickMs,
														layer.startMs
													) ?? ''} rotate({layer.rotate ?? 0}deg) scaleX({layer.flipH
														? -1
														: 1}) scaleY({layer.flipV ? -1 : 1}); opacity:{layer.opacity ??
														1}; filter:{layerLookCss(layer)};"
													aria-label={`Image layer ${li + 1}`}
												>
													{#if layerAssets.bitmaps.has(layer.src) || (layer.baseSrc && layerAssets.bitmaps.has(layer.baseSrc))}
														<!-- Crop preview (user ask 2026-08-26): with a crop, the box
													     shows ONLY the cropped region — the full bitmap sits inside
													     at scaled negative insets, mirroring the exact source-rect
													     the export draws (paintImageOverlays). -->
														{#if layer.crop}
															<div class="pointer-events-none relative size-full overflow-hidden">
																<img
																	src={layerAssets.renderSrcs.get(layer.src) ??
																		layerAssets.renderSrcs.get(layer.baseSrc ?? '') ??
																		layer.src}
																	alt=""
																	crossOrigin="anonymous"
																	class="absolute max-h-none max-w-none select-none {layerAssets.bitmaps.get(
																		layer.src
																	)?.complete
																		? ''
																		: 'opacity-60'}"
																	style="left:{(-layer.crop.x / layer.crop.w) * 100}%; top:{(-layer
																		.crop.y /
																		layer.crop.h) *
																		100}%; width:{(1 / layer.crop.w) * 100}%; height:{(1 /
																		layer.crop.h) *
																		100}%; max-width:none; max-height:none;"
																	draggable="false"
																/>
															</div>
														{:else}
															<img
																src={layerAssets.renderSrcs.get(layer.src) ??
																	layerAssets.renderSrcs.get(layer.baseSrc ?? '') ??
																	layer.src}
																alt=""
																crossOrigin="anonymous"
																class="pointer-events-none max-h-full max-w-full select-none {layerAssets.bitmaps.get(
																	layer.src
																)?.complete
																	? ''
																	: 'opacity-60'}"
																draggable="false"
															/>
														{/if}
													{:else}
														<span
															class="grid size-full place-items-center rounded-lg border border-dashed border-white/40 bg-black/30 text-[10px] font-bold text-white/80"
														>
															{layerBusy ? 'loading…' : 'IMG'}
														</span>
													{/if}
													{#if erasingLayerId === layer.id}
														<!-- Brush surface: sits INSIDE the box, so its local
													     coordinates already include rotation/flip. -->
														<MemeEraseSurface
															radius={eraseBrushPct / 100}
															onCommit={(stroke) => commitLayerErase(layer.id, stroke)}
														/>
													{/if}
													{#if selectedLayerId === layer.id && erasingLayerId !== layer.id}
														<!-- Resize handle: bottom-right corner, pointer-down starts
											     size mode (patched via the stage move handler).
											     stopPropagation keeps the layer's own move-grab from
											     overwriting the resize drag mode. -->
														<span
															role="button"
															tabindex="-1"
															onpointerdown={(e) => {
																e.stopPropagation();
																onLayerPointerDown(e, layer, 'resize');
															}}
															class="absolute -right-1.5 -bottom-1.5 grid size-5 cursor-nwse-resize place-items-center rounded-full border border-warm-500 bg-black/80 text-warm-500"
															aria-label={`Resize image layer ${li + 1}`}
														>
															<Icon name="i-lucide-maximize-2" class="size-3" />
														</span>
													{/if}
												</div>
											{/if}
										{/each}

										{#if stageDip.coverage > 0}
											<div
												class="pointer-events-none absolute inset-0 z-10"
												style="background:{stageDip.color};opacity:{stageDip.coverage}"
												aria-hidden="true"
											></div>
										{/if}

										{#if busy}
											<div
												class="absolute inset-0 z-20 grid place-items-center bg-black/55 backdrop-blur-[2px]"
											>
												<div class="w-44 text-center">
													<Icon
														name="i-lucide-loader-circle"
														class="mx-auto size-8 animate-spin text-warm-500"
													/>
													<p class="mt-2 text-[12px] font-bold text-white">
														{progressLabel}{#if phase === 'rendering' || phase === 'uploading'}
															· {Math.round(progress)}%{/if}
													</p>
													{#if phase === 'rendering' || phase === 'uploading'}
														<div class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20">
															<div
																class="h-full rounded-full bg-warm-500 transition-[width] duration-200"
																style={`width:${progress}%`}
															></div>
														</div>
													{/if}
												</div>
											</div>
										{/if}
									</div>
								</div>
							</div>
							<MemeStageMediaControls
								{busy}
								staging={gifStageBusy}
								sourceLibraryId={swapLibMenuId}
								gifPickerId={swapGifMenuId}
								bind:keepLayout={keepLayoutOnSwap}
								bind:showUrlForm={showSwapUrlForm}
								bind:url={gifUrl}
								urlBusy={gifUrlBusy}
								onChooseFile={() => fileInput?.click()}
								onQueue={() => queueInput?.click()}
								onOpenSource={(source) => void loadSourceFromUrl(source.url, source.label)}
								onAddLayer={(source) =>
									void addImageLayer({ url: source.url }, undefined, {
										atMs: timelineActive ? stageMediaMs() : undefined
									})}
								onPickGif={swapGifFromLib}
								onSubmitUrl={() => void importGifFromUrl()}
								onRemove={clearMedia}
								onNew={requestNew}
							/>
						</div>
					{/snippet}

					{#snippet timelinePane()}
						{#if expertTimeline && mediaKind === 'video'}
							<!-- Clip order is timeline editing, so it lives with the scrubber
							     (it used to float mid-stage, over the preview). -->
							<MemeExpertClipPanel
								clips={videoClips}
								bind:selectedId={selectedClipId}
								onSelect={(clip, index) => {
									const before = videoClips
										.slice(0, index)
										.reduce((total, item) => total + (item.endSec - item.startSec), 0);
									scrubPreview(before);
									// A clip starts exactly where the previous one ends, and the
									// seek maps boundaries to the previous clip — keep the tap's clip.
									selectedClipId = clip.id;
								}}
								onMove={(direction) => {
									if (selectedClipId) videoClips = moveClip(videoClips, selectedClipId, direction);
								}}
								rate={playbackRate}
								{speedWindows}
								onDissolve={(clipId, dissolveSec) => {
									videoClips = videoClips.map((item) => {
										if (item.id !== clipId) return item;
										if (dissolveSec <= 0) {
											const { dissolveSec: _drop, ...rest } = item;
											void _drop;
											return rest;
										}
										return { ...item, dissolveSec };
									});
								}}
								onDip={(clipId, dipSec, dipTo) => {
									videoClips = videoClips.map((item) => {
										if (item.id !== clipId) return item;
										if (dipSec <= 0) {
											const { dipSec: _dropSec, dipTo: _dropTo, ...rest } = item;
											void _dropSec;
											void _dropTo;
											return rest;
										}
										return { ...item, dipSec, dipTo };
									});
								}}
								onFreeze={(clipId, freezeSec) => {
									videoClips = videoClips.map((item) =>
										item.id === clipId
											? freezeSec > 0
												? { ...item, freezeSec }
												: (() => {
														const { freezeSec: _drop, ...rest } = item;
														void _drop;
														return rest;
													})()
											: item
									);
								}}
								onExit={exitExpertTimeline}
							/>
						{/if}
						<MemeTimeline
							durationSec={editorTimelineDurationSec}
							seconds={editorTimelineSeconds}
							playing={previewPlaying}
							fps={exportSettings.fps}
							onPlayPause={togglePreview}
							onStepFrame={stepPlayheadFrames}
							onScrub={scrubTimeline}
							soundOn={previewSoundOn}
							onToggleSound={togglePreviewSound}
							overlays={timelineOverlays}
							layers={timelineLayers}
							drawings={timelineDrawings}
							cues={timelineCues}
							baseTrack={timelineBaseTrack}
							onPatchBase={usesTrimmedTimeline ? patchTimelineBase : undefined}
							onBaseDragStart={beginBaseDrag}
							selectedBase={selectedBaseTrack}
							onSelectBase={() => {
								selectedBaseTrack = true;
								if (expertTimeline) {
									const mapped = sourceTimeAt(videoClips, stageSeconds);
									selectedClipId = mapped ? (videoClips[mapped.clipIndex]?.id ?? null) : null;
								}
								selectedId = null;
								selectedLayerId = null;
								selectedCueId = null;
								selectedDrawingGroupId = null;
							}}
							{busy}
							selectedOverlayId={selectedId}
							{selectedLayerId}
							selectedDrawingId={selectedDrawingGroupId}
							{selectedCueId}
							onSelectOverlay={(id) => {
								selectedId = id;
								selectedLayerId = null;
								selectedCueId = null;
								selectedDrawingGroupId = null;
								selectedBaseTrack = false;
							}}
							onSelectLayer={(id) => {
								selectedLayerId = id;
								selectedId = null;
								selectedCueId = null;
								selectedDrawingGroupId = null;
								selectedBaseTrack = false;
							}}
							onSelectDrawing={(id) => {
								selectedDrawingGroupId = id;
								selectedId = null;
								selectedLayerId = null;
								selectedCueId = null;
								selectedBaseTrack = false;
							}}
							onSelectCue={(id) => {
								selectedCueId = id;
								selectedId = null;
								selectedLayerId = null;
								selectedBaseTrack = false;
							}}
							onPatchOverlay={(id, patch) => patchOverlay(id, patchFromTimeline(patch))}
							onPatchLayer={(id, patch) => patchLayer(id, patchFromTimeline(patch))}
							onPatchDrawing={(id, patch) => {
								// Bars on the ruler are in ruler time (trim-projected or
								// expert export time); drawings are stored in media time.
								patchDrawingGroup(id, {
									...(patch.startMs !== undefined
										? { startMs: timelineToMediaMs(patch.startMs) }
										: {}),
									...(patch.visibleFromMs !== undefined
										? { visibleFromMs: timelineToMediaMs(patch.visibleFromMs) }
										: {}),
									...(patch.visibleUntilMs !== undefined
										? { visibleUntilMs: timelineToMediaMs(patch.visibleUntilMs) }
										: {})
								});
							}}
							onStartDrawingEdit={beginDrawingTimelineEdit}
							onRemoveLayer={removeLayer}
							onReorderLayer={moveLayerRow}
							onPatchCue={(id, atMs) => retimeSfxCue(id, timelineToMediaMs(atMs))}
							onPatchCueLength={trimSfxCue}
							onPatchCueLane={moveSfxCueLane}
							cueMetaFor={cueMeta}
						/>
						<MemeTimelineQuickActions
							{busy}
							{mediaKind}
							{timelineActive}
							{stageSeconds}
							selectedOverlayId={selectedId}
							{selectedLayerId}
							{expertTimeline}
							hasSelectedClip={!!selectedClipId}
							canDeleteClip={videoClips.length > 1}
							onEnableExpert={enableExpertTimeline}
							onSplitVideo={splitVideoClipAtPlayhead}
							onDeleteClip={removeSelectedVideoClip}
							onCutVideo={cutVideoAtPlayhead}
							onSplitSelected={splitSelectedAtPlayhead}
							onAddCaption={addCaptionAtPlayhead}
							onAddSound={() => popovers.open(sfxMenuId)}
							onAutoMeme={() => {
								// One-tap Auto Meme: analyze (if no cards yet), then open the
								// Sound Studio where the ladder renders — no hunting for it.
								if (!suggestionGroups.length) void buildSuggestions();
								soundDialogOpen = true;
							}}
							autoMemeReady={suggestionGroups.length > 0}
							analyzing={suggestBusy}
						>
							{#snippet insertExtra()}
								<MemeTimelineImagePicker
									id={tlImageMenuId}
									seconds={stageSeconds}
									busy={layerBusy}
									bind:url={layerUrl}
									bind:showUrl={showTlLayerUrlForm}
									urlBusy={layerUrlBusy}
									onBrowse={() => {
										pendingLayerAtMs = stageMediaMs();
										layerInput?.click();
										popovers.close();
									}}
									onSubmitUrl={() => {
										void addLayerFromUrl(stageMediaMs());
										popovers.close();
									}}
									onPickGif={(gif) => void addLayerFromGifLib(gif, stageMediaMs())}
								/>
								{#if mediaKind === 'video'}
									<button
										type="button"
										onclick={() => void pickPosterAt(currentSourceSec())}
										disabled={busy || !stageVideo}
										title="Use the frame at the playhead as the poster/thumbnail"
										class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-image-up" class="size-3.5" />
										Poster @ {formatDuration(currentSourceSec())}
									</button>
								{/if}
							{/snippet}
						</MemeTimelineQuickActions>
					{/snippet}

					{#snippet toolsPane()}
						<!-- Tool rail: a standard tool grid that swaps one contextual panel
						     into the rail. No stacked pickers, no modal sticker dialog. -->
						<div class="flex min-w-0 flex-col gap-3 lg:h-full lg:min-h-0">
							{#if activeTool}
								<div
									class="flex shrink-0 items-center gap-1 border-b border-[var(--ui-border-muted)] pb-2.5"
								>
									<button
										type="button"
										onclick={() => (activeTool = null)}
										aria-label="Back to all tools"
										class="-ml-1.5 grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
									>
										<Icon name="i-lucide-chevron-left" class="size-4" />
									</button>
									<h2 class="min-w-0 flex-1 truncate text-[13px] font-bold text-[var(--ui-text)]">
										{toolTitle}
									</h2>
								</div>
							{:else}
								<!-- Tool grid: two columns of tiles with live hints. On short
								     viewports the GRID scrolls and Drafts stays pinned below it, so
								     the resume surface never scrolls out of reach. -->
								<div
									class="grid shrink-0 scrollbar-thin grid-cols-2 gap-1.5 lg:min-h-0 lg:flex-1 lg:content-start lg:overflow-y-auto lg:pr-1"
								>
									{#if AI_ENABLED}
										<button
											type="button"
											onclick={() => openTool('ai')}
											class="group flex flex-col items-start gap-0.5 rounded-xl border border-warm-500/30 bg-warm-500/6 px-2 py-1.5 text-left transition hover:border-warm-500/50 hover:bg-warm-500/12 active:scale-[0.98]"
										>
											<span
												class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
											>
												<Icon name="i-lucide-sparkles" class="size-4" />
											</span>
											<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
												Studio AI
											</span>
											<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
												ask · approve
											</span>
										</button>
									{/if}
									<button
										type="button"
										onclick={() => openTool('templates')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-layout-template" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Templates
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{TEMPLATES.length} layouts
										</span>
									</button>
									<button
										type="button"
										disabled={busy}
										onclick={() => addOverlay()}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98] disabled:opacity-40"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-type" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Text
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{overlays.length
												? `${overlays.length} caption${overlays.length === 1 ? '' : 's'}`
												: '+ Add caption'}
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('stickers')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-smile-plus" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Stickers
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											emoji · GIF · icons
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('image')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-image-plus" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Image
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{imageLayers.length}/{MAX_IMAGE_OVERLAYS} layers
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('fx')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-wand-sparkles" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Effects
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{fxWindows.length ? `${fxWindows.length} on track` : 'flash · glitch · shake'}
										</span>
									</button>
									<button
										type="button"
										disabled={!looksAvailable}
										title={looksAvailable
											? 'Color grades for the base media'
											: 'This browser cannot preview looks'}
										onclick={() => openTool('look')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98] disabled:opacity-40"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-sparkles" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Looks
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{!looksAvailable
												? 'not supported here'
												: lookId === 'none'
													? 'color grades'
													: (MEME_LOOKS.find((look) => look.id === lookId)?.label ??
														'color grades')}
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('speed')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-gauge" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Speed ramp
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{speedWindows.length ? `${speedWindows.length} ramps` : 'ramp inside a clip'}
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('zoom')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-zoom-in" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Zoom
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{zoomWindows.length
												? `${zoomWindows.length} punch${zoomWindows.length === 1 ? '' : 'es'}`
												: 'punch-in motion'}
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('buddy')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-bitcoin" class="size-4" />
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Buddy
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											mascot · props
										</span>
									</button>
									<button
										type="button"
										onclick={() => openTool('draw')}
										class="group flex flex-col items-start gap-0.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)] active:scale-[0.98]"
									>
										<span
											class="relative grid size-6 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
										>
											<Icon name="i-lucide-pencil-line" class="size-4" />
											{#if drawActive}
												<span
													class="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-warm-500 ring-2 ring-[var(--ui-bg-muted)]"
												></span>
											{/if}
										</span>
										<span class="w-full truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											Draw
										</span>
										<span class="w-full truncate text-[10px] text-[var(--ui-text-muted)]">
											{drawActive ? 'drawing on' : 'pen · colors · record'}
										</span>
									</button>
								</div>
								<!-- Drafts live under the add-tools: it's the resume surface,
								     not another thing to add. -->
								<!-- Drafts is the resume surface: pinned below the scrolling
								     grid so it never scrolls out of reach. -->
								<button
									type="button"
									onclick={() => openTool('drafts')}
									class="flex h-9 w-full shrink-0 items-center gap-2 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2.5 text-left transition hover:border-warm-500/40 hover:bg-[var(--ui-bg-accented)]"
								>
									<Icon name="i-lucide-folder-open" class="size-4 text-warm-500" />
									<span class="flex-1 text-[11.5px] font-bold text-[var(--ui-text)]">Drafts</span>
									<span
										class="rounded-full bg-[var(--ui-bg)] px-1.5 font-mono text-[10px] text-[var(--ui-text-muted)]"
									>
										{memeSlots.list.length}
									</span>
								</button>
							{/if}

							{#if activeTool === 'drafts'}
								<MemeDraftsPanel
									{busy}
									{dirty}
									{slotBusyId}
									{currentSlotId}
									bind:slotName
									onSave={saveCurrentSlot}
									onNewDraft={requestNew}
									onOpen={openSlot}
									onDuplicate={duplicateSlot}
									onRename={renameSlot}
									onRemove={removeSlot}
								/>
							{:else if activeTool === 'templates'}
								<MemeTemplateSlotTools
									{overlays}
									mediaKind={mediaKind ?? undefined}
									{busy}
									bind:templateName
									bind:showTemplateSave
									{applyTemplate}
									{applyImageLayout}
									{applySavedTemplate}
									{newDraftFromSavedTemplate}
									{removeSavedTemplate}
									{saveCurrentTemplate}
									currentPubkey={me?.pk ?? ''}
								/>
							{:else if activeTool === 'draw'}
								<div class="flex flex-col gap-2">
									<button
										type="button"
										disabled={busy}
										onclick={() => (drawActive = !drawActive)}
										aria-pressed={drawActive}
										class="flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[12.5px] font-bold transition active:scale-[0.99] disabled:opacity-40 {drawActive
											? 'bg-[var(--brand-fill)] text-white'
											: 'border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text)] hover:border-warm-500/40'}"
									>
										<Icon name="i-lucide-pencil-line" class="size-4" />
										{drawActive ? 'Drawing on — tap to stop' : 'Start drawing'}
									</button>
									<button
										type="button"
										disabled={busy}
										onclick={openRecordingPreflight}
										class="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:border-warm-500/40 hover:text-[var(--brand-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-circle-dot" class="size-3.5 text-red-500" /> Record performance
									</button>
									{#if recordingPreflightOpen && recordingCapabilities}
										<div
											class="mt-2 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] p-2"
										>
											<div class="flex items-center justify-between gap-2">
												<span class="text-[10px] font-bold text-[var(--ui-text)]"
													>Performance check</span
												>
												<button
													type="button"
													onclick={() => (recordingPreflightOpen = false)}
													aria-label="Close performance check"
													class="text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
													><Icon name="i-lucide-x" class="size-3" /></button
												>
											</div>
											<div class="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1 text-[9.5px]">
												{#each [['Pointer drawing', recordingCapabilities?.pointer], ['Microphone', recordingCapabilities?.microphone], ['Canvas capture', recordingCapabilities?.canvasCapture], ['Video recorder', recordingCapabilities?.mediaRecorder]] as capability (capability[0])}
													<span class={capability[1] ? 'text-emerald-600' : 'text-red-500'}
														>● {capability[0]}</span
													>
												{/each}
											</div>
											<button
												type="button"
												disabled={!recordingCapabilities?.pointer}
												onclick={beginPerformanceCountdown}
												class="mt-2 w-full rounded-full bg-[var(--brand-fill)] px-2 py-1 text-[10px] font-bold text-white disabled:opacity-40"
												>Start drawing take</button
											>
											<button
												type="button"
												disabled={!recordingCapabilities?.microphone}
												onclick={() => {
													recordingPreflightOpen = false;
													soundDialogOpen = true;
												}}
												class="mt-2 w-full rounded-full bg-[var(--brand-fill)] px-2 py-1 text-[10px] font-bold text-white disabled:opacity-40"
												>Continue to microphone</button
											>
										</div>
									{/if}
									{#if performanceCountdown !== null || performanceRecording}
										<div
											class="mt-2 rounded-lg border border-red-500/35 bg-red-500/10 px-2 py-1.5 text-[10px] font-bold text-red-500"
											role="status"
										>
											{#if performanceCountdown !== null}
												Starting performance in {performanceCountdown}…
												<button
													type="button"
													onclick={stopPerformanceRecording}
													class="ml-2 rounded border border-red-500/35 px-1.5 py-0.5 text-[9px]"
													>Cancel</button
												>
											{:else}
												<span class="inline-flex items-center gap-1"
													><span class="size-1.5 animate-pulse rounded-full bg-red-500"
													></span>Recording {formatDuration(performanceElapsedMs / 1000)}</span
												>
												<button
													type="button"
													onclick={stopPerformanceRecording}
													class="ml-2 rounded bg-red-500 px-1.5 py-0.5 text-[9px] text-white"
													>Stop</button
												>
											{/if}
										</div>
									{/if}
									{#if performanceReview}
										<div
											class="mt-2 rounded-lg border border-warm-500/30 bg-warm-500/10 p-2 text-[10px]"
										>
											<div class="font-bold text-[var(--ui-text)]">Review latest take</div>
											<p class="mt-0.5 text-[var(--ui-text-muted)]">
												{formatDuration(performanceReview.durationMs / 1000)} · {performanceReview
													.drawingGroupIds.length} drawing{performanceReview.drawingGroupIds
													.length === 1
													? ''
													: 's'} · {performanceReview.cueIds.length} cue{performanceReview.cueIds
													.length === 1
													? ''
													: 's'}
											</p>
											<div class="mt-1.5 flex gap-1">
												<button
													type="button"
													onclick={() => (performanceReviewId = null)}
													class="rounded-full bg-[var(--brand-fill)] px-2 py-1 text-[9px] font-bold text-white"
													>Keep</button
												>
												<button
													type="button"
													onclick={() => retryPerformanceTake(performanceReview!.id)}
													class="rounded-full px-2 py-1 text-[9px] font-bold text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]"
													>Retry</button
												>
												<button
													type="button"
													onclick={() => discardPerformanceTake(performanceReview!.id)}
													class="rounded-full px-2 py-1 text-[9px] font-bold text-red-500 hover:bg-red-500/10"
													>Discard</button
												>
											</div>
										</div>
									{/if}
									{#if drawActive}
										<div class="mt-2 flex flex-wrap items-center gap-1">
											{#each ['pen', 'marker', 'eraser', 'line', 'arrow', 'rectangle', 'ellipse'] as tool (tool)}
												<button
													type="button"
													onclick={() => (drawingTool = tool as DrawingTool)}
													aria-pressed={drawingTool === tool}
													class="rounded-full px-2 py-1 text-[10px] font-bold {drawingTool === tool
														? 'bg-warm-500/15 text-[var(--brand-text)]'
														: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]'}"
													>{tool}</button
												>
											{/each}
											<input
												type="color"
												bind:value={drawingColor}
												onchange={(event) =>
													rememberDrawingColor((event.currentTarget as HTMLInputElement).value)}
												aria-label="Drawing color"
												class="ml-1 size-6 cursor-pointer rounded border-0 bg-transparent p-0"
											/>
										</div>
										<div class="mt-1.5 flex flex-wrap items-center gap-1">
											<span class="mr-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
												>Colors</span
											>
											{#each DRAWING_RECOMMENDED_COLORS as paletteColor (paletteColor)}
												<button
													type="button"
													onclick={() => selectDrawingColor(paletteColor)}
													aria-label={`Use ${paletteColor} drawing color`}
													aria-pressed={drawingColor.toLowerCase() === paletteColor}
													class="size-4 rounded-full border border-black/25 ring-offset-1 ring-offset-[var(--ui-bg)] {drawingColor.toLowerCase() ===
													paletteColor
														? 'ring-2 ring-warm-500'
														: 'hover:scale-110'}"
													style={`background-color: ${paletteColor}`}
												></button>
											{/each}
										</div>
										{#if drawingRecentColors.length}
											<div class="mt-1 flex flex-wrap items-center gap-1">
												<span class="mr-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
													>Recent</span
												>
												{#each drawingRecentColors as recentColor (recentColor)}
													<button
														type="button"
														onclick={() => selectDrawingColor(recentColor)}
														aria-label={`Use recent ${recentColor} drawing color`}
														aria-pressed={drawingColor.toLowerCase() === recentColor}
														class="size-4 rounded-full border border-black/25 ring-offset-1 ring-offset-[var(--ui-bg)] {drawingColor.toLowerCase() ===
														recentColor
															? 'ring-2 ring-warm-500'
															: 'hover:scale-110'}"
														style={`background-color: ${recentColor}`}
													></button>
												{/each}
											</div>
										{/if}
										<label
											class="mt-2 flex items-center gap-2 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
											>Size <input
												type="range"
												min="0.3"
												max="6"
												step="0.1"
												value={drawingWidth * 100}
												oninput={(e) =>
													(drawingWidth =
														Number((e.currentTarget as HTMLInputElement).value) / 100)}
												class="h-1 flex-1 accent-warm-500"
											/></label
										>
										<label
											class="mt-1.5 flex items-center gap-2 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
											>Opacity <input
												type="range"
												min="10"
												max="100"
												step="5"
												value={drawingOpacity * 100}
												oninput={(event) =>
													(drawingOpacity =
														Number((event.currentTarget as HTMLInputElement).value) / 100)}
												class="h-1 flex-1 accent-warm-500"
											/></label
										>
										<div class="mt-1.5 flex flex-wrap items-center gap-1">
											<button
												type="button"
												onclick={() => (drawingPressureEnabled = !drawingPressureEnabled)}
												aria-pressed={drawingPressureEnabled}
												class="rounded-full px-2 py-1 text-[10px] font-bold {drawingPressureEnabled
													? 'bg-warm-500/15 text-[var(--brand-text)]'
													: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]'}"
												>Pressure</button
											>
											<button
												type="button"
												onclick={() => (drawWithFinger = !drawWithFinger)}
												aria-pressed={drawWithFinger}
												class="rounded-full px-2 py-1 text-[10px] font-bold {drawWithFinger
													? 'bg-warm-500/15 text-[var(--brand-text)]'
													: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]'}"
												>Finger</button
											>
										</div>
										<div class="mt-1.5 flex flex-wrap items-center gap-1">
											<span class="mr-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
												>Smooth</span
											>
											{#each ['off', 'smooth', 'strong'] as smoothing (smoothing)}
												<button
													type="button"
													onclick={() => (drawingSmoothing = smoothing as DrawingSmoothing)}
													aria-pressed={drawingSmoothing === smoothing}
													class="rounded-full px-2 py-1 text-[10px] font-bold {drawingSmoothing ===
													smoothing
														? 'bg-warm-500/15 text-[var(--brand-text)]'
														: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]'}"
													>{smoothing}</button
												>
											{/each}
										</div>
										<div class="mt-2 border-t border-[var(--ui-border-muted)] pt-2">
											<div class="mb-1 flex items-center justify-between">
												<span class="text-[10px] font-bold text-[var(--ui-text-muted)]"
													>Live sound pad</span
												>
												<span class="font-mono text-[9px] text-[var(--ui-text-muted)]"
													>@ {formatDuration(performanceClockMs() / 1000)}</span
												>
											</div>
											<div class="grid grid-cols-3 gap-1">
												{#each ['pop', 'boom', 'ding', 'whoosh', 'laugh', 'bruh'] as sfx (sfx)}
													<button
														type="button"
														disabled={busy || sfxCues.length >= 16}
														onclick={() => addLiveSfxCue(sfx as MemeSfxId)}
														class="rounded-md bg-[var(--ui-bg)] px-1.5 py-1.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:bg-warm-500/10 hover:text-[var(--brand-text)] disabled:opacity-30"
														>{sfxLabels[sfx as MemeSfxId]}</button
													>
												{/each}
											</div>
										</div>
										{#if drawingGroups.length}
											<div class="mt-2 space-y-1">
												{#each drawingGroups as group, index (group.id)}
													<div
														class="flex items-center gap-1 rounded-lg px-1.5 py-1 {selectedDrawingGroup?.id ===
														group.id
															? 'bg-warm-500/10'
															: 'bg-[var(--ui-bg)]/50'}"
													>
														<button
															type="button"
															onclick={() => {
																selectedDrawingGroupId = group.id;
																selectedCueId = null;
																selectedId = null;
																selectedLayerId = null;
																selectedBaseTrack = false;
															}}
															class="min-w-0 flex-1 truncate text-left text-[10px] font-bold text-[var(--ui-text)]"
															>{group.label}</button
														>
														<button
															type="button"
															onclick={() =>
																commitDrawingGroupPatch(group.id, { hidden: !group.hidden })}
															aria-label={group.hidden
																? `Show ${group.label}`
																: `Hide ${group.label}`}
															class="rounded p-0.5 text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]"
															><Icon
																name={group.hidden ? 'i-lucide-eye-off' : 'i-lucide-eye'}
																class="size-3"
															/></button
														>
														<button
															type="button"
															onclick={() =>
																commitDrawingGroupPatch(group.id, { locked: !group.locked })}
															aria-label={group.locked
																? `Unlock ${group.label}`
																: `Lock ${group.label}`}
															class="rounded p-0.5 text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]"
															><Icon
																name={group.locked ? 'i-lucide-lock' : 'i-lucide-lock-open'}
																class="size-3"
															/></button
														>
														<button
															type="button"
															disabled={index === drawingGroups.length - 1}
															onclick={() => moveDrawingGroup(group.id, 1)}
															aria-label={`Bring ${group.label} forward`}
															class="rounded p-0.5 text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] disabled:opacity-30"
															><Icon name="i-lucide-arrow-up" class="size-3" /></button
														>
														<button
															type="button"
															disabled={index === 0}
															onclick={() => moveDrawingGroup(group.id, -1)}
															aria-label={`Send ${group.label} backward`}
															class="rounded p-0.5 text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] disabled:opacity-30"
															><Icon name="i-lucide-arrow-down" class="size-3" /></button
														>
														<button
															type="button"
															onclick={() => removeDrawingGroup(group.id)}
															aria-label={`Delete ${group.label}`}
															class="rounded p-0.5 text-red-500 hover:bg-red-500/10"
															><Icon name="i-lucide-trash-2" class="size-3" /></button
														>
													</div>
												{/each}
											</div>
											<label
												class="mt-2 flex items-center gap-2 text-[10px] font-bold text-[var(--ui-text-muted)]"
												>Name <input
													value={selectedDrawingGroup?.label ?? ''}
													disabled={!selectedDrawingGroup}
													onchange={(event) => {
														const group = selectedDrawingGroup;
														if (group)
															commitDrawingGroupPatch(group.id, {
																label: (event.currentTarget as HTMLInputElement).value.slice(0, 40)
															});
													}}
													class="min-w-0 flex-1 rounded bg-[var(--ui-bg)] px-1.5 py-1 text-[10px] text-[var(--ui-text)] outline-none"
												/></label
											>
											{#if selectedDrawingStroke}
												<div class="mt-2 border-t border-[var(--ui-border-muted)] pt-2">
													<div class="flex items-center justify-between gap-2">
														<span class="text-[10px] font-bold text-[var(--ui-text-muted)]"
															>Selected style</span
														>
														<input
															type="color"
															value={selectedDrawingStroke.color}
															onchange={(event) =>
																setSelectedDrawingColor(
																	(event.currentTarget as HTMLInputElement).value
																)}
															aria-label="Selected drawing color"
															class="size-5 cursor-pointer rounded border-0 bg-transparent p-0"
														/>
													</div>
													<label
														class="mt-1 flex items-center gap-2 text-[10px] font-bold text-[var(--ui-text-muted)]"
														>Width <input
															type="range"
															min="0.3"
															max="6"
															step="0.1"
															value={selectedDrawingStroke.width * 100}
															onchange={(event) =>
																patchSelectedDrawingStyle({
																	color: selectedDrawingStroke.color,
																	width:
																		Number((event.currentTarget as HTMLInputElement).value) / 100,
																	opacity: selectedDrawingStroke.opacity
																})}
															class="h-1 flex-1 accent-warm-500"
														/></label
													>
													<label
														class="mt-1 flex items-center gap-2 text-[10px] font-bold text-[var(--ui-text-muted)]"
														>Opacity <input
															type="range"
															min="10"
															max="100"
															step="5"
															value={selectedDrawingStroke.opacity * 100}
															onchange={(event) =>
																patchSelectedDrawingStyle({
																	color: selectedDrawingStroke.color,
																	width: selectedDrawingStroke.width,
																	opacity:
																		Number((event.currentTarget as HTMLInputElement).value) / 100
																})}
															class="h-1 flex-1 accent-warm-500"
														/></label
													>
												</div>
											{/if}
											<div class="mt-2 flex flex-wrap items-center gap-1">
												<span class="mr-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
													>Playback</span
												>
												{#each ['static', 'replay', 'hold'] as playback (playback)}
													<button
														type="button"
														onclick={() => setDrawingPlayback(playback as DrawingGroup['playback'])}
														aria-pressed={selectedDrawingGroup?.playback === playback}
														class="rounded-full px-2 py-1 text-[10px] font-bold {selectedDrawingGroup?.playback ===
														playback
															? 'bg-warm-500/15 text-[var(--brand-text)]'
															: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)]'}"
														>{playback}</button
													>
												{/each}
											</div>
											<div class="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-1.5">
												<label class="min-w-0 text-[10px] font-bold text-[var(--ui-text-muted)]"
													>Appear
													<input
														type="number"
														min="0"
														max={timelineDurationSec || undefined}
														step="0.1"
														value={((selectedDrawingGroup?.visibleFromMs ?? 0) / 1000).toFixed(1)}
														onchange={(event) =>
															setDrawingVisibleFrom(
																Number((event.currentTarget as HTMLInputElement).value)
															)}
														class="mt-0.5 w-full rounded bg-[var(--ui-bg)] px-1.5 py-1 text-[10px] text-[var(--ui-text)] outline-none"
													/>
												</label>
												<label class="min-w-0 text-[10px] font-bold text-[var(--ui-text-muted)]"
													>End
													<input
														type="number"
														min={selectedDrawingGroup
															? selectedDrawingGroup.visibleFromMs / 1000
															: 0}
														max={timelineDurationSec || undefined}
														step="0.1"
														placeholder="Always"
														value={selectedDrawingGroup?.visibleUntilMs === undefined
															? ''
															: (selectedDrawingGroup.visibleUntilMs / 1000).toFixed(1)}
														onchange={(event) => {
															const value = (event.currentTarget as HTMLInputElement).value;
															setDrawingVisibleUntil(value === '' ? null : Number(value));
														}}
														class="mt-0.5 w-full rounded bg-[var(--ui-bg)] px-1.5 py-1 text-[10px] text-[var(--ui-text)] outline-none"
													/>
												</label>
												<button
													type="button"
													onclick={placeDrawingAtPlayhead}
													title="Set drawing start to the current playhead"
													class="rounded-full px-2 py-1 text-[10px] font-bold text-[var(--brand-text)] hover:bg-warm-500/10"
													>Use playhead</button
												>
											</div>
											<button
												type="button"
												disabled={!selectedDrawingGroup || !timelineActive}
												onclick={splitDrawingAtPlayhead}
												class="mt-1.5 rounded-full px-2 py-1 text-[10px] font-bold text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)] disabled:opacity-30"
												>Split at playhead</button
											>
										{/if}
										<div class="mt-2 flex items-center gap-1">
											<button
												type="button"
												disabled={!drawingUndo.length}
												onclick={undoDrawing}
												class="rounded-full px-2 py-1 text-[10px] font-bold text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] disabled:opacity-30"
												>Undo</button
											><button
												type="button"
												disabled={!drawingRedo.length}
												onclick={redoDrawing}
												class="rounded-full px-2 py-1 text-[10px] font-bold text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] disabled:opacity-30"
												>Redo</button
											><button
												type="button"
												disabled={!drawingGroups.length}
												onclick={clearDrawings}
												class="rounded-full px-2 py-1 text-[10px] font-bold text-red-500 hover:bg-red-500/10 disabled:opacity-30"
												>Clear</button
											>
										</div>
									{/if}
								</div>
							{:else if activeTool === 'stickers'}
								<!-- Stickers & emoji hub, inline: glyph emoji become text
								     stickers, custom emojis / SVG icons / GIFs become image
								     layers — one panel, five sources. -->
								<MemeMediaHubDialog
									inline
									onAdd={addSticker}
									onPickCustom={(emoji) => {
										void addImageLayer({ url: emoji.url }, undefined, {
											atMs: timelineActive ? stageMediaMs() : undefined
										});
									}}
									onPickSvg={(icon) => {
										void addImageLayer({ url: icon.url, name: icon.name }, undefined, {
											atMs: timelineActive ? stageMediaMs() : undefined
										});
									}}
									onPickGif={(gif) =>
										void addLayerFromGifLib(gif, timelineActive ? stageMediaMs() : undefined)}
									onAddGifs={(gifs) => {
										// Mass production: each pick lands as a layer with a 2s window at
										// the playhead, staggered 250ms apart (same as Image-layer tools).
										const base = stageMediaMs();
										for (let i = 0; i < gifs.length; i++) {
											void addLayerFromGifLib(
												gifs[i]!,
												timelineActive ? base + i * 250 : undefined
											);
										}
									}}
									onBrowse={() => {
										pendingLayerAtMs = timelineActive ? stageMediaMs() : null;
										layerInput?.click();
									}}
									layerSlots={Math.max(0, MAX_IMAGE_OVERLAYS - imageLayers.length)}
								/>
							{:else if activeTool === 'buddy'}
								<!-- Buddy picker (tp-bitcoin §16): the Bitz Buddy mascot pack as
								     bundled sticker layers — rides the image-layer pipeline. -->
								<MemeBuddyPicker
									inline
									id={buddyMenuId}
									{busy}
									layerCount={imageLayers.length}
									onAdd={(figure) => {
										// Buddy figures drop in with their feel-good default motion
										// (breathe/pop/bounce…) — clearable in the inspector.
										void addImageLayer(
											{
												url: figure.src,
												motionId: figure.motion === 'none' ? undefined : figure.motion
											},
											1,
											{ atMs: timelineActive ? stageMediaMs() : undefined }
										);
									}}
								/>
							{:else if activeTool === 'image'}
								<!-- Add image layers (PNG/GIF/WebP/SVG): local file, https URL or
								     GIF library (sticker-sized layer — NOT the base-media swap).
								     Managing layers (select/z-order/timing/replace/remove/edit)
								     lives in the right-panel Image-layers card — one surface. -->
								<MemeImageLayerTools
									inline
									id={imageMenuId}
									layers={imageLayers}
									bind:showUrlForm={showLayerUrlForm}
									bind:url={layerUrl}
									{mediaKind}
									{timelineActive}
									{stageSeconds}
									loading={layerBusy}
									urlBusy={layerUrlBusy}
									onBrowse={() => {
										pendingLayerAtMs = timelineActive ? stageMediaMs() : null;
										layerInput?.click();
									}}
									onInsertFrame={() => void insertFrameLayer()}
									onAddUrl={() => void addLayerFromUrl()}
									onAddGif={(gif, atMs) => void addLayerFromGifLib(gif, atMs)}
								/>
							{:else if activeTool === 'look'}
								<!-- Looks: color grades for the base media (preview = CSS filter,
								     export = ctx.filter — WYSIWYG). -->
								<MemeLookPicker
									inline
									id={lookMenuId}
									{lookId}
									intensity={lookIntensity}
									onPick={(id) => {
										lookId = id;
										// A new grade starts at full strength; the strength
										// slider then dials THIS look.
										lookIntensity = 1;
									}}
									onIntensity={(value) => (lookIntensity = value)}
									{adjust}
									onAdjust={(value) => (adjust = value)}
								/>
							{:else if activeTool === 'fx'}
								<!-- Frame-FX picker (Meme Pack V1 Layer 2): timed windows of
								     glitch/flash/shake/… burned into every export + remix wire. -->
								<MemeFxPicker
									inline
									id={fxMenuId}
									windows={fxWindows}
									stageSeconds={timelineActive ? stageSeconds : 0}
									{timelineActive}
									durationSec={timelineDurationSec}
									{busy}
									onAdd={addFxWindow}
									onRemove={removeFxWindow}
									onIntensity={patchFxIntensity}
									onEnableTimeline={activateTimeline}
								/>
							{:else if activeTool === 'zoom'}
								<!-- Zoom punches (remix wire z): punch-in windows at the playhead —
							     they compose onto the stage framing live and burn into exports. -->
								<MemeZoomPicker
									inline
									id={zoomMenuId}
									windows={zoomWindows}
									stageSeconds={timelineActive ? stageSeconds : 0}
									{timelineActive}
									{busy}
									onAdd={addZoomWindow}
									onRemove={removeZoomWindow}
									onFactor={patchZoomFactor}
									onEnableTimeline={activateTimeline}
								/>
							{:else if activeTool === 'speed'}
								<!-- Speed-ramp picker (Meme Pack V1 Layer 2): timed
								     slow-mo/speed-up windows riding the preview clock. -->
								<MemeSpeedPicker
									inline
									id={speedMenuId}
									windows={speedWindows}
									stageSeconds={timelineActive ? stageSeconds : 0}
									{timelineActive}
									durationSec={timelineDurationSec}
									{busy}
									onAdd={addSpeedWindow}
									onRate={patchSpeedRate}
									onRemove={removeSpeedWindow}
									onEnableTimeline={activateTimeline}
								/>
							{:else if activeTool === 'ai'}
								<StudioAiPanel context={aiContext} host={aiHost} />
							{/if}
						</div>
					{/snippet}

					{#snippet inspectorPane()}
						<MemeInspectorPanel
							{imageLayers}
							bind:selectedLayerId
							bind:layerTimingId
							layerBitmaps={layerAssets.bitmaps}
							layerRenderSrcs={layerAssets.renderSrcs}
							{layerBusy}
							onAddLayerImage={() => layerInput?.click()}
							onMoveLayer={moveLayerRow}
							onOpenCropLayer={openLayerCrop}
							canRemoveBgFor={(src) => !layerAssets.isAnimatedSource(src)}
							onRemoveBg={(layer) => void enableLayerCutout(layer)}
							{erasingLayerId}
							onEraseLayer={(layer) => startLayerErase(layer.id)}
							onArrangeLayer={arrangeLayer}
							onReplaceLayer={(id) => {
								replaceLayerForId = id;
								replaceLayerInput?.click();
							}}
							{busy}
							videoExportSupported={videoMemeSupported}
							{overlays}
							bind:selectedId
							bind:timingId
							bind:fxId
							{selectedCueId}
							onSelectCue={(id) => {
								selectedCueId = id;
								selectedId = null;
								selectedLayerId = null;
								selectedBaseTrack = false;
							}}
							onPatchCueTrim={setSfxCueTrim}
							{mediaKind}
							{timelineActive}
							{patchOverlay}
							{moveOverlay}
							{moveOverlayRow}
							{removeOverlay}
							onAddClassic={() => applyTemplate(TEMPLATES[0])}
							onApplyStyleToAll={applyCaptionLookToAll}
							bind:caption
							softCaptionLimit={publicSoftCaptionLimit}
							hardCaptionLimit={publicHardCaptionLimit}
							{artboardId}
							artboardWidth={renderTarget.width}
							artboardHeight={renderTarget.height}
							customArtboardWidth={customArtboard.width}
							customArtboardHeight={customArtboard.height}
							staging={gifStageBusy}
							{blankBg}
							{mediaZoom}
							{mediaPanX}
							{mediaPanY}
							onArtboard={setArtboard}
							onCustomArtboard={setCustomArtboard}
							onBackground={(color) => void applyBackgroundColor(color)}
							onFraming={(patch) => {
								if (patch.zoom !== undefined) mediaZoom = patch.zoom;
								if (patch.panX !== undefined) mediaPanX = patch.panX;
								if (patch.panY !== undefined) mediaPanY = patch.panY;
							}}
							videoDuration={meta?.duration ?? null}
							bind:trimStart={trimStartSec}
							bind:trimEnd={trimEndSec}
							trimDurationSec={trimDuration}
							{exportDurationSec}
							bind:playbackRate
							{stageSeconds}
							canPreview={!!stageVideo}
							onSetLength={setTrimLength}
							onPreviewCut={() => {
								if (!stageVideo) return;
								stageVideo.currentTime = trimStartSec;
								stageVideo.playbackRate = playbackRate;
								void stageVideo.play();
							}}
							gifDuration={gif?.duration ?? null}
							cues={sfxCues}
							bind:pinnedLength={pinnedLengthSec}
							menuId={sfxMenuId}
							{animated}
							bind:includeSourceAudio
							bind:sourceAudioGain
							analyzing={suggestBusy}
							suggestions={suggestionGroups}
							{smartMatches}
							onApplySmartMatch={applySmartMatch}
							onOpenSoundStudio={() => (soundDialogOpen = true)}
							onOpenShareSound={() => (shareSoundDialogOpen = true)}
							onPreviewSynth={previewSfx}
							onStopPreview={stopSoundPreview}
							onAddSynth={addSfxCue}
							onAddCustom={addCustomCue}
							onRemoveLibrarySound={removeSoundFromLibrary}
							onImportAudio={() => soundFileInput?.click()}
							onSyncCaptions={syncCaptionsToCues}
							onBuildSuggestions={() => void buildSuggestions()}
							onApplySuggestion={applySuggestion}
							onSeek={scrubPreview}
							onRemoveCue={removeSfxCue}
							bind:destinations
							bind:publishDetailsOpen
							bind:sensitive
							bind:showPow
							bind:license
							bind:aiAssisted
							bind:splitsOpen
							bind:splitRows
							bind:pow
							{phase}
							{powProgress}
							{writeRelayCount}
							kindNip={kindInfo?.nip}
							onCancelMining={() => mineController?.abort()}
							onPatchLayer={patchLayer}
							onRemoveLayer={removeLayer}
							onDuplicateLayer={duplicateLayer}
							onPublish={() => void submit()}
							{exportFormat}
							{videoMemeSupported}
							onFormat={(format) => (exportFormat = format)}
						/>
					{/snippet}

					<!-- Full-page pro layout (mass production): tool rail · big stage ·
						     inspector — panes scroll on their own; the timeline bar stays pinned.
						     Mobile stacks the panes in one scroll column. -->
					{#if remixSource}
						<div
							class="flex shrink-0 items-center gap-2 border-b border-warm-500/25 bg-warm-500/10 px-4 py-2 text-[12px] font-semibold text-[var(--brand-text)]"
						>
							<Icon name="i-lucide-repeat" class="size-3.5 shrink-0" />
							<span class="truncate"
								>Remix of “{remixLabel}” · captions &amp; sounds credited via remix tags</span
							>
						</div>
					{/if}
					<div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
						<!-- Tool rail (left): add things to the meme -->
						<aside
							class="order-2 shrink-0 scrollbar-thin px-3 pt-3 pb-1 sm:px-4 lg:order-1 lg:w-[280px] lg:overflow-y-auto lg:border-r lg:border-[var(--ui-border-muted)] lg:py-4 lg:pr-3.5 lg:pl-4"
							aria-label="Meme tools"
						>
							{@render toolsPane()}
						</aside>
						<!-- Stage (center): the WYSIWYG mirror, as tall as the viewport allows.
							     A zoomed-in stage overflows the pane — scroll to pan. -->
						<section
							class="order-1 flex min-h-0 flex-1 scrollbar-thin flex-col items-center justify-center gap-2 overflow-y-auto p-3 sm:p-4 lg:order-2"
						>
							{@render stagePane()}
						</section>
						<!-- Inspector (right): selection, composition, sound, publish -->
						<aside
							class="order-3 shrink-0 scrollbar-thin px-3 pt-3 pb-1 sm:px-4 lg:w-[330px] lg:overflow-y-auto lg:border-l lg:border-[var(--ui-border-muted)] lg:py-4 lg:pr-4 lg:pl-3.5 xl:w-[368px]"
							aria-label="Meme inspector"
						>
							{@render inspectorPane()}
						</aside>
					</div>
					<MemeTimelineDock
						bind:collapsed={timelineCollapsed}
						active={timelineActive}
						showFrames={stripFrames}
						durationSec={meta?.duration ?? 0}
						thumbUrls={frameThumbs}
						playheadSec={stageSeconds}
						{trimStartSec}
						{trimEndSec}
						posterSec={posterAtSec}
						posterUrl={posterDataUrl}
						{busy}
						onScrub={scrubTo}
						onPickPoster={(seconds) => void pickPosterAt(seconds)}
						timeline={timelinePane}
					/>
				{/if}
			</div>

			<!-- Footer -->
			{#if file}
				<MemeStudioFooter
					captionCount={overlays.length}
					{captionsOutsideFeed}
					kindLabel={kindInfo?.label ?? 'Meme'}
					{mediaKind}
					width={renderTarget.width}
					height={renderTarget.height}
					mediaLoaded={!!file}
					{busy}
					{canPost}
					signedIn={!!me}
					{progressLabel}
					{progress}
					{phase}
					{destinations}
					{exportFormat}
					{outputFormatLabel}
					videoExportSupported={canRenderVideoMeme()}
					onFormat={(format) => (exportFormat = format)}
					onCancel={requestClose}
					onExport={() => void exportFile()}
					onPublish={() => (publishDetailsOpen = true)}
				/>
			{/if}
		</div>

		<!-- Discard confirmation -->
		{#if confirmDiscard}
			<MemeDiscardDialog
				intent={discardIntent}
				onKeep={keepEditing}
				onDiscard={discard}
				onSave={() => {
					void saveCurrentSlot().then(startFresh);
				}}
			/>
		{/if}

		<!-- Layer source-image crop editor (user ask 2026-08-26). -->
		{#if croppingLayer}
			<MemeLayerCropDialog
				layer={croppingLayer}
				renderSrc={layerAssets.renderSrcs.get(croppingLayer.src) ?? null}
				onApply={(crop) => applyLayerCrop(croppingLayer!.id, crop)}
				onCancel={() => (croppingLayerId = null)}
			/>
		{/if}
	</div>
{/if}

<MemeStudioInputs
	bind:fileInput
	bind:layerInput
	bind:queueInput
	bind:soundInput={soundFileInput}
	bind:replaceInput={replaceLayerInput}
	{pickFormat}
	onFile={onFileInput}
	onLayer={onLayerFileInput}
	onReplace={onReplaceLayerInput}
	onQueue={onQueueInput}
	onSound={(sound) => void soundIO.importFile(sound)}
/>
<MemePublishOptions
	bind:destinations
	bind:caption
	bind:mentions={captionMentions}
	bind:altText
	{altSuggestion}
	bind:open={publishDetailsOpen}
	bind:sensitive
	bind:showPow
	bind:license
	bind:aiAssisted
	bind:splitsOpen
	bind:splitRows
	bind:pow
	{busy}
	{phase}
	{powProgress}
	{writeRelayCount}
	kindNip={kindInfo?.nip}
	softCaptionLimit={publicSoftCaptionLimit}
	hardCaptionLimit={publicHardCaptionLimit}
	{exportFormat}
	{mediaKind}
	videoExportSupported={videoMemeSupported}
	{previewUrl}
	posterUrl={posterDataUrl}
	onFormat={(format) => (exportFormat = format)}
	onCancelMining={() => mineController?.abort()}
	onPublish={() => void submit()}
/>
<MemeShareSoundWidget bind:open={shareSoundDialogOpen} showTrigger={false} />
<MemeSoundDialog
	{musicSoundId}
	{musicGain}
	{musicLoop}
	onMusicBed={(patch) => {
		if (patch.soundId !== undefined) musicSoundId = patch.soundId;
		if (patch.gain !== undefined) musicGain = patch.gain;
		if (patch.loop !== undefined) musicLoop = patch.loop;
	}}
	bind:open={soundDialogOpen}
	bind:cues={sfxCues}
	labels={sfxLabels}
	durations={sfxDurations}
	libraryLabel={(soundId) => soundLibrary.list.find((s) => s.id === soundId)?.label}
	libraryDuration={(soundId) => soundLibrary.list.find((s) => s.id === soundId)?.durationSec}
	librarySounds={soundLibrary.list.map((sound) => ({
		id: sound.id,
		label: sound.label,
		durationSec: sound.durationSec
	}))}
	sharedSounds={sharedSounds.map((s) => ({
		id: s.eventId,
		label: s.label,
		durationSec: s.durationSec,
		soundId: soundLibrary.list.find((l) => l.label === s.label)?.id
	}))}
	{stageSeconds}
	durationSec={mediaKind === 'video' ? (meta?.duration ?? 0) : (gif?.duration ?? 0)}
	{busy}
	onPreviewSynth={(sfx) => previewSfx(sfx)}
	onPreviewLibrary={(soundId) => previewSoundById(soundId)}
	onStopPreview={stopSoundPreview}
	onAddSynth={(sfx) => addSfxCue(sfx)}
	onAddLibrary={(soundId) => addCustomCueById(soundId)}
	onRemoveLibrary={removeSoundFromLibrary}
	onImportAudio={() => soundFileInput?.click()}
	onToggleMic={(name) => void soundIO.toggleMic(name)}
	onPauseResumeMic={() => soundIO.pauseResumeMic()}
	recording={soundIO.recording}
	recordingPaused={soundIO.recordingPaused}
	micDenied={soundIO.micDenied}
	recordingElapsedSec={soundIO.recordingElapsedSec}
	videoSources={videoSoundSources}
	{videoSoundBusy}
	onAddFromVideo={(source) => void addSoundFromVideo(source)}
>
	{#snippet waveform()}
		{#if lastAnalysis && analysisWindows.length}
			<CueWaveform
				durationSec={mediaKind === 'video' ? (meta?.duration ?? 0) : (gif?.duration ?? 0)}
				windows={analysisWindows}
				silence={lastAnalysis.silence}
				peaks={lastAnalysis.peaks}
				speech={lastAnalysis.speechSegments}
			/>
		{/if}
	{/snippet}
</MemeSoundDialog>
