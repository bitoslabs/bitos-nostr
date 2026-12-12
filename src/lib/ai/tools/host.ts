/**
 * The seam between the AI layer and a studio shell.
 *
 * `MemeStudio.svelte` (and later `StudioMobileEditor.svelte`) implement this
 * interface in-place. Nothing under `lib/ai/` imports the editor, so the tool
 * catalog stays testable and the mobile shell can reuse it.
 */
import type { MemeTextOverlay } from '$lib/meme/schema';
import type { MemeLookId } from '$lib/meme/look';
import type { ZoomWindow } from '$lib/meme/zoom-track';

export interface StudioCaptionSummary {
	id: string;
	text: string;
	x: number;
	y: number;
	size: number;
	color: string;
	font: string;
	caps: boolean;
	stroke: boolean;
	bar: boolean;
	startMs?: number;
	endMs?: number;
}

export interface StudioTemplateSummary {
	id: string;
	label: string;
	slots: number;
}

/**
 * The publish draft the meme will ship with (the caption under the post, not
 * the captions burned into the frame). The assistant may read it and propose a
 * new one, but publishing stays a creator action.
 *
 * Only content that is about to be public belongs here: the device-local
 * recent-hashtag history stays out of the AI payload.
 */
export interface StudioPostDraft {
	caption: string;
	/** Hashtags parsed from the caption, lowercase, no leading `#`. */
	hashtags: string[];
	/** Character cap the caption composer enforces. */
	limit: number;
}

export interface StudioSnapshot {
	mediaKind: 'image' | 'video' | null;
	durationSec: number;
	artboard: string;
	look: string;
	trim: { startSec: number; endSec: number };
	playbackRate: number;
	captions: StudioCaptionSummary[];
	counts: {
		sfx: number;
		zoom: number;
		fx: number;
		speed: number;
		layers: number;
		drawings: number;
	};
	templates: StudioTemplateSummary[];
	captionLimit: number;
	post: StudioPostDraft;
	/** Cheap fingerprint of the editable state — proposals expire if it moves. */
	hash: string;
}

/** One atomic edit inside a proposal batch. */
export type StudioChange =
	| { op: 'add-captions'; captions: MemeTextOverlay[] }
	| { op: 'set-captions'; captions: MemeTextOverlay[] }
	| {
			op: 'update-caption';
			id: string;
			patch: Partial<
				Pick<
					MemeTextOverlay,
					| 'text'
					| 'x'
					| 'y'
					| 'size'
					| 'color'
					| 'font'
					| 'caps'
					| 'stroke'
					| 'bar'
					| 'startMs'
					| 'endMs'
				>
			>;
	  }
	| { op: 'remove-captions'; ids: string[] }
	/**
	 * Replace the publish caption draft. `base` is the caption the proposal was
	 * built from — the host rejects the change if the creator typed since.
	 */
	| { op: 'post-caption'; text: string; base: string }
	| { op: 'trim'; startSec: number; endSec: number; playbackRate?: number }
	| { op: 'look'; lookId: MemeLookId }
	| { op: 'zoom'; windows: ZoomWindow[] };

export interface StudioProposalBatch {
	/** Short human title for the approval card ("Add 3 captions"). */
	title: string;
	/** Grouping used by the auto-apply policy. */
	kind: 'captions' | 'caption-edit' | 'remove' | 'post' | 'trim' | 'look' | 'zoom';
	/** Destructive edits are never auto-applied and show a warning tone. */
	destructive: boolean;
	changes: StudioChange[];
}

export type ApplyResult = { ok: true } | { ok: false; reason: string };

export interface StudioAudioClip {
	/** Raw base64 WAV, no data: prefix. */
	base64: string;
	mimeType: string;
	fileName: string;
	durationSec: number;
}

export interface MemeToolHost {
	snapshot(): StudioSnapshot;
	/** Apply every change as one undoable step. */
	applyBatch(batch: StudioProposalBatch): ApplyResult;
	/** Ghost-render additions without touching the project. */
	previewBatch(batch: StudioProposalBatch): void;
	clearPreview(): void;
	/** Downscaled JPEG of the current frame (only used with the media scope). */
	captureFrame(maxSide?: number): Promise<string | null>;
	/** Mono WAV of the source audio (only used with the audio scope). */
	extractAudioClip(): Promise<StudioAudioClip | null>;
}
