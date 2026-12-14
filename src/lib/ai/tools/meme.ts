/**
 * Studio tool catalog: JSON schemas for the model and the local builders that
 * turn validated arguments into ordinary editor objects.
 *
 * Safety posture (matches `bdgo-ai-service/docs/tools-and-mcp.md`):
 *  - `get_*` / `list_*` read tools run automatically and never mutate;
 *  - every mutation is `propose_*` and only reaches the project through the
 *    approval card (the service also blocks `propose_*` for workspace staff);
 *  - arguments are clamped with the editor's own normalizers, so a model
 *    cannot exceed the UI's limits.
 */
import { makeOverlay, MAX_OVERLAYS, MAX_OVERLAY_CHARS } from '$lib/meme/schema';
import type { MemeTextOverlay } from '$lib/meme/schema';
import { MEME_LOOKS, memeLookOf } from '$lib/meme/look';
import { normalizeZoomWindows } from '$lib/meme/zoom-track';
import type { AiToolDefinition } from '../transport/types';
import type { MemeToolHost, StudioProposalBatch, StudioSnapshot } from './host';

const FONTS = ['impact', 'sans', 'serif', 'mono'] as const;
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
const MAX_PROPOSED_CAPTIONS = 8;
/** NIP-01 hashtag charset (same as the caption composer's chips). */
const TAG_RE = /^[\p{L}\p{N}_-]{2,60}$/u;
const MAX_POST_TAGS = 6;

function num(raw: unknown, fallback: number): number {
	const value = Number(raw);
	return Number.isFinite(value) ? value : fallback;
}

function bool(raw: unknown): boolean | undefined {
	return typeof raw === 'boolean' ? raw : undefined;
}

export interface ReadToolResult {
	tool: string;
	ok: true;
	data: unknown;
}

export type ProposalResult =
	{ ok: true; batch: StudioProposalBatch } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

const captionFields = {
	type: 'object',
	properties: {
		text: { type: 'string', description: `Caption text (max ${MAX_OVERLAY_CHARS} chars)` },
		x: { type: 'number', description: 'Center X, 0-1' },
		y: { type: 'number', description: 'Center Y, 0-1' },
		size: { type: 'number', description: 'Font size relative to stage height, 0.03-0.22' },
		color: { type: 'string', description: 'Hex color, e.g. #ffffff' },
		font: { type: 'string', enum: [...FONTS] },
		caps: { type: 'boolean' },
		stroke: { type: 'boolean', description: 'Classic meme outline' },
		bar: { type: 'boolean', description: 'Dark pill behind the text' },
		startSec: { type: 'number', description: 'First visible second (video only)' },
		endSec: { type: 'number', description: 'Last visible second (video only)' }
	},
	required: ['text'],
	additionalProperties: false
} as const;

export const STUDIO_TOOL_DEFINITIONS: AiToolDefinition[] = [
	{
		name: 'get_studio_state',
		description:
			'Read the current Meme Studio project: media kind, duration, trim, look, caption/track counts and limits. Call this before proposing edits.',
		parameters: { type: 'object', properties: {}, additionalProperties: false }
	},
	{
		name: 'list_captions',
		description:
			'List the captions currently on the meme with their id, text, position, style and visibility window. Use the ids when editing.',
		parameters: { type: 'object', properties: {}, additionalProperties: false }
	},
	{
		name: 'list_templates',
		description:
			'List the built-in meme templates the creator can apply (id, label, how many caption slots).',
		parameters: { type: 'object', properties: {}, additionalProperties: false }
	},
	{
		name: 'get_post_draft',
		description:
			'Read the publish draft of the finished meme: the public post caption text and the hashtags parsed from it. Call this before writing a caption so you extend the draft instead of discarding it.',
		parameters: { type: 'object', properties: {}, additionalProperties: false }
	},
	{
		name: 'propose_post_caption',
		description:
			'Propose the post caption that ships with the meme (and optional hashtags). This fills the caption draft only — it never publishes; the creator still taps Post. Read list_captions first so the post matches the joke. Requires approval.',
		parameters: {
			type: 'object',
			properties: {
				text: {
					type: 'string',
					description: 'Caption text (no @mentions; the composer caps it at 1000 chars)'
				},
				hashtags: {
					type: 'array',
					items: { type: 'string' },
					maxItems: MAX_POST_TAGS,
					description: 'Hashtags without the leading #; duplicates are dropped'
				},
				mode: {
					type: 'string',
					enum: ['replace', 'append'],
					description: 'Default replace; append adds after the current draft'
				}
			},
			required: ['text'],
			additionalProperties: false
		}
	},
	{
		name: 'transcribe_clip',
		description:
			'Transcribe the clip audio to text so you can propose captions from what is said. Requires the creator to enable audio sharing for AI; if it is off the tool returns audio_scope_disabled.',
		parameters: {
			type: 'object',
			properties: {
				lang: { type: 'string', enum: ['lo', 'th', 'en'], description: 'Spoken language hint' }
			},
			additionalProperties: false
		}
	},
	{
		name: 'propose_captions',
		description:
			'Propose adding or replacing captions. This does not edit the meme: it opens an approval card the creator must accept. Max 12 captions total, 300 chars each.',
		parameters: {
			type: 'object',
			properties: {
				mode: { type: 'string', enum: ['append', 'replace'], description: 'Default append' },
				captions: {
					type: 'array',
					items: captionFields,
					minItems: 1,
					maxItems: MAX_PROPOSED_CAPTIONS
				}
			},
			required: ['captions'],
			additionalProperties: false
		}
	},
	{
		name: 'propose_caption_style',
		description:
			'Propose restyling one caption (color, font, caps, outline, bar, size) or every caption with all=true. Requires approval.',
		parameters: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Caption id from list_captions' },
				all: { type: 'boolean', description: 'Apply the same patch to every caption' },
				color: { type: 'string' },
				font: { type: 'string', enum: [...FONTS] },
				caps: { type: 'boolean' },
				stroke: { type: 'boolean' },
				bar: { type: 'boolean' },
				size: { type: 'number' }
			},
			additionalProperties: false
		}
	},
	{
		name: 'propose_remove_captions',
		description:
			'Propose removing captions by id, or every caption with all=true. Destructive; requires approval.',
		parameters: {
			type: 'object',
			properties: {
				ids: { type: 'array', items: { type: 'string' }, maxItems: MAX_OVERLAYS },
				all: { type: 'boolean' }
			},
			additionalProperties: false
		}
	},
	{
		name: 'propose_trim',
		description:
			'Propose trimming the source video (startSec/endSec, optional playbackRate 0.25-3) for a shorter, punchier meme. Requires approval.',
		parameters: {
			type: 'object',
			properties: {
				startSec: { type: 'number' },
				endSec: { type: 'number' },
				playbackRate: { type: 'number', description: '0.25-3, default 1' }
			},
			required: ['startSec', 'endSec'],
			additionalProperties: false
		}
	},
	{
		name: 'propose_look',
		description: `Propose a color grade for the base media. One of: ${MEME_LOOKS.map((look) => look.id).join(', ')}. Requires approval.`,
		parameters: {
			type: 'object',
			properties: { lookId: { type: 'string' } },
			required: ['lookId'],
			additionalProperties: false
		}
	},
	{
		name: 'propose_zoom',
		description:
			'Propose punch-in zoom windows on the video (max 16 total, each at most 4s, factor 1.1-4). Requires approval.',
		parameters: {
			type: 'object',
			properties: {
				windows: {
					type: 'array',
					minItems: 1,
					maxItems: 8,
					items: {
						type: 'object',
						properties: {
							startSec: { type: 'number' },
							endSec: { type: 'number' },
							factor: { type: 'number' },
							cx: { type: 'number', description: 'Focus X 0-1, default 0.5' },
							cy: { type: 'number', description: 'Focus Y 0-1, default 0.5' }
						},
						required: ['startSec', 'endSec', 'factor'],
						additionalProperties: false
					}
				}
			},
			required: ['windows'],
			additionalProperties: false
		}
	}
];

export const STUDIO_TOOL_NAMES = STUDIO_TOOL_DEFINITIONS.map((tool) => tool.name);

// ---------------------------------------------------------------------------
// Read tools
// ---------------------------------------------------------------------------

export function runReadTool(name: string, snapshot: StudioSnapshot): ReadToolResult | null {
	switch (name) {
		case 'get_studio_state':
			return {
				tool: name,
				ok: true,
				data: {
					mediaKind: snapshot.mediaKind,
					durationSec: snapshot.durationSec,
					artboard: snapshot.artboard,
					look: snapshot.look,
					trim: snapshot.trim,
					playbackRate: snapshot.playbackRate,
					captionCount: snapshot.captions.length,
					captionLimit: snapshot.captionLimit,
					tracks: snapshot.counts,
					templateCount: snapshot.templates.length,
					postCaptionChars: snapshot.post.caption.length,
					postHashtagCount: snapshot.post.hashtags.length
				}
			};
		case 'get_post_draft':
			return { tool: name, ok: true, data: snapshot.post };
		case 'list_captions':
			return { tool: name, ok: true, data: { captions: snapshot.captions } };
		case 'list_templates':
			return { tool: name, ok: true, data: { templates: snapshot.templates } };
		default:
			return null;
	}
}

// ---------------------------------------------------------------------------
// Proposal builders
// ---------------------------------------------------------------------------

function buildCaption(raw: unknown): MemeTextOverlay | null {
	if (!raw || typeof raw !== 'object') return null;
	const input = raw as Record<string, unknown>;
	const text = typeof input.text === 'string' ? input.text.trim().slice(0, MAX_OVERLAY_CHARS) : '';
	if (!text) return null;
	const startSec = input.startSec === undefined ? undefined : Math.max(0, num(input.startSec, 0));
	const endSec = input.endSec === undefined ? undefined : Math.max(0, num(input.endSec, 0));
	const overlay = makeOverlay({
		text,
		x: num(input.x, 0.5),
		y: num(input.y, 0.5),
		size: num(input.size, 0.09),
		color: typeof input.color === 'string' && COLOR_RE.test(input.color) ? input.color : '#ffffff',
		font: FONTS.includes(input.font as (typeof FONTS)[number])
			? (input.font as MemeTextOverlay['font'])
			: 'impact',
		caps: bool(input.caps) ?? false,
		stroke: bool(input.stroke) ?? true,
		bar: bool(input.bar) ?? false,
		...(startSec !== undefined ? { startMs: Math.round(startSec * 1000) } : {}),
		...(endSec !== undefined && startSec !== undefined
			? { endMs: Math.round(Math.max(endSec, startSec + 0.2) * 1000) }
			: {})
	});
	return overlay.text.trim() ? overlay : null;
}

function captionWindow(caption: MemeTextOverlay): string {
	if (caption.startMs === undefined) return '';
	return ` @${(caption.startMs / 1000).toFixed(1)}-${((caption.endMs ?? caption.startMs) / 1000).toFixed(1)}s`;
}

export function buildProposal(
	name: string,
	args: Record<string, unknown>,
	snapshot: StudioSnapshot
): ProposalResult {
	switch (name) {
		case 'propose_captions':
			return proposeCaptions(args, snapshot);
		case 'propose_caption_style':
			return proposeCaptionStyle(args, snapshot);
		case 'propose_remove_captions':
			return proposeRemoveCaptions(args, snapshot);
		case 'propose_post_caption':
			return proposePostCaption(args, snapshot);
		case 'propose_trim':
			return proposeTrim(args, snapshot);
		case 'propose_look':
			return proposeLook(args);
		case 'propose_zoom':
			return proposeZoom(args, snapshot);
		default:
			return { ok: false, error: `Unknown tool "${name}".` };
	}
}

function proposeCaptions(args: Record<string, unknown>, snapshot: StudioSnapshot): ProposalResult {
	const raw = Array.isArray(args.captions) ? args.captions : [];
	const existing = snapshot.captions.length;
	const mode = args.mode === 'replace' ? 'replace' : 'append';
	const capacity = mode === 'replace' ? MAX_OVERLAYS : MAX_OVERLAYS - existing;
	if (capacity <= 0) {
		return {
			ok: false,
			error: `The meme already has ${existing} captions (limit ${MAX_OVERLAYS}); remove some first.`
		};
	}
	const captions = raw
		.slice(0, Math.min(MAX_PROPOSED_CAPTIONS, capacity))
		.map(buildCaption)
		.filter((caption): caption is MemeTextOverlay => caption !== null);
	if (!captions.length) {
		return { ok: false, error: 'No usable caption text was provided.' };
	}
	return {
		ok: true,
		batch: {
			title:
				mode === 'replace'
					? `Replace captions with ${captions.length}`
					: `Add ${captions.length} caption${captions.length === 1 ? '' : 's'}`,
			kind: 'captions',
			destructive: mode === 'replace',
			changes: [
				{
					op: mode === 'replace' ? 'set-captions' : 'add-captions',
					captions
				}
			]
		}
	};
}

function patchFrom(args: Record<string, unknown>): Partial<MemeTextOverlay> {
	const patch: Partial<MemeTextOverlay> = {};
	if (typeof args.color === 'string' && COLOR_RE.test(args.color)) patch.color = args.color;
	if (FONTS.includes(args.font as (typeof FONTS)[number]))
		patch.font = args.font as MemeTextOverlay['font'];
	if (typeof args.caps === 'boolean') patch.caps = args.caps;
	if (typeof args.stroke === 'boolean') patch.stroke = args.stroke;
	if (typeof args.bar === 'boolean') patch.bar = args.bar;
	if (args.size !== undefined) patch.size = num(args.size, 0.09);
	return patch;
}

function proposeCaptionStyle(
	args: Record<string, unknown>,
	snapshot: StudioSnapshot
): ProposalResult {
	const patch = patchFrom(args);
	if (!Object.keys(patch).length) {
		return { ok: false, error: 'No style fields were provided.' };
	}
	const all = args.all === true;
	const target =
		typeof args.id === 'string' ? snapshot.captions.find((row) => row.id === args.id) : undefined;
	if (!all && !target) {
		return { ok: false, error: 'Caption id not found — call list_captions first.' };
	}
	const ids = all ? snapshot.captions.map((row) => row.id) : [target!.id];
	if (!ids.length) return { ok: false, error: 'There are no captions to restyle yet.' };
	const changes = ids.map((id) => ({ op: 'update-caption' as const, id, patch }));
	return {
		ok: true,
		batch: {
			title: all ? `Restyle all ${ids.length} captions` : 'Restyle caption',
			kind: 'caption-edit',
			destructive: false,
			changes
		}
	};
}

function proposeRemoveCaptions(
	args: Record<string, unknown>,
	snapshot: StudioSnapshot
): ProposalResult {
	const all = args.all === true;
	const ids = all
		? snapshot.captions.map((row) => row.id)
		: Array.isArray(args.ids)
			? args.ids.filter((id): id is string => typeof id === 'string')
			: [];
	const known = new Set(snapshot.captions.map((row) => row.id));
	const matched = ids.filter((id) => known.has(id));
	if (!matched.length) {
		return { ok: false, error: 'No matching caption ids — call list_captions first.' };
	}
	return {
		ok: true,
		batch: {
			title: all
				? 'Remove every caption'
				: `Remove ${matched.length} caption${matched.length === 1 ? '' : 's'}`,
			kind: 'remove',
			destructive: true,
			changes: [{ op: 'remove-captions', ids: matched }]
		}
	};
}

/** Normalize model tags: strip `#`, lowercase, valid charset, dedupe, cap. */
function normalizeTags(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	const tags: string[] = [];
	for (const item of raw) {
		if (typeof item !== 'string') continue;
		const tag = item.trim().replace(/^#+/, '').toLowerCase();
		if (!TAG_RE.test(tag) || seen.has(tag)) continue;
		seen.add(tag);
		tags.push(tag);
		if (tags.length >= MAX_POST_TAGS) break;
	}
	return tags;
}

function proposePostCaption(
	args: Record<string, unknown>,
	snapshot: StudioSnapshot
): ProposalResult {
	const limit = Math.max(1, snapshot.post.limit);
	const base = snapshot.post.caption;
	const mode = args.mode === 'append' ? 'append' : 'replace';
	const rawText = typeof args.text === 'string' ? args.text.trim() : '';
	const composed = mode === 'append' && base.trim() ? `${base.trim()} ${rawText}`.trim() : rawText;
	if (!composed) return { ok: false, error: 'The post caption was empty.' };

	// Keep tags the model asked for, but never duplicate one already in the draft.
	const present = new Set(
		[...composed.matchAll(/#([\p{L}\p{N}_-]+)/gu)].map((match) => match[1].toLowerCase())
	);
	const extra = normalizeTags(args.hashtags).filter((tag) => !present.has(tag));
	const suffix = extra.length ? ` ${extra.map((tag) => `#${tag}`).join(' ')}` : '';
	const text = `${composed.slice(0, Math.max(0, limit - suffix.length)).trimEnd()}${suffix}`.trim();
	if (!text) return { ok: false, error: 'The post caption was empty.' };
	if (text === base.trim()) {
		return { ok: false, error: 'That is already the current post caption — nothing to change.' };
	}
	return {
		ok: true,
		batch: {
			title: mode === 'append' ? 'Extend the post caption' : 'Set the post caption',
			kind: 'post',
			destructive: false,
			changes: [{ op: 'post-caption', text, base }]
		}
	};
}

function proposeTrim(args: Record<string, unknown>, snapshot: StudioSnapshot): ProposalResult {
	if (snapshot.mediaKind !== 'video') {
		return { ok: false, error: 'Trim only applies to video memes.' };
	}
	const duration = snapshot.durationSec;
	const startSec = Math.max(0, Math.min(num(args.startSec, 0), Math.max(0, duration - 0.5)));
	const endSec = Math.max(startSec + 0.5, Math.min(num(args.endSec, duration), duration));
	const rate = Math.min(3, Math.max(0.25, num(args.playbackRate, 1)));
	if (endSec - startSec < 0.5) {
		return { ok: false, error: 'The trim window must be at least half a second.' };
	}
	return {
		ok: true,
		batch: {
			title: `Trim ${startSec.toFixed(1)}s-${endSec.toFixed(1)}s${rate !== 1 ? ` at ${rate}x` : ''}`,
			kind: 'trim',
			destructive: true,
			changes: [
				{
					op: 'trim',
					startSec: Math.round(startSec * 10) / 10,
					endSec: Math.round(endSec * 10) / 10,
					...(rate !== 1 ? { playbackRate: rate } : {})
				}
			]
		}
	};
}

function proposeLook(args: Record<string, unknown>): ProposalResult {
	const lookId = memeLookOf(args.lookId);
	if (!args.lookId || (lookId === 'none' && args.lookId !== 'none')) {
		return {
			ok: false,
			error: `Unknown look. Use one of: ${MEME_LOOKS.map((look) => look.id).join(', ')}.`
		};
	}
	return {
		ok: true,
		batch: {
			title: `Apply ${MEME_LOOKS.find((look) => look.id === lookId)?.label ?? lookId} look`,
			kind: 'look',
			destructive: false,
			changes: [{ op: 'look', lookId }]
		}
	};
}

function proposeZoom(args: Record<string, unknown>, snapshot: StudioSnapshot): ProposalResult {
	if (snapshot.mediaKind !== 'video') {
		return { ok: false, error: 'Zoom punches only apply to video memes.' };
	}
	const raw = Array.isArray(args.windows) ? args.windows : [];
	const windows = normalizeZoomWindows(
		raw.map((item) => {
			const window = (item ?? {}) as Record<string, unknown>;
			return {
				startMs: Math.round(num(window.startSec, 0) * 1000),
				endMs: Math.round(num(window.endSec, 0) * 1000),
				factor: num(window.factor, 1.2),
				cx: num(window.cx, 0.5),
				cy: num(window.cy, 0.5)
			};
		})
	);
	if (!windows.length) {
		return { ok: false, error: 'No valid zoom windows (end must be after start, factor > 1).' };
	}
	const room = 16 - snapshot.counts.zoom;
	if (room <= 0) return { ok: false, error: 'The zoom track is already full (16 windows).' };
	const take = windows.slice(0, room);
	return {
		ok: true,
		batch: {
			title: `Add ${take.length} zoom punch${take.length === 1 ? '' : 'es'}`,
			kind: 'zoom',
			destructive: false,
			changes: [{ op: 'zoom', windows: take }]
		}
	};
}

/**
 * Human-readable lines for the approval card. Kept here so the card never has
 * to understand editor objects.
 */
export function describeBatch(batch: StudioProposalBatch): string[] {
	const lines: string[] = [];
	for (const change of batch.changes) {
		if (change.op === 'add-captions' || change.op === 'set-captions') {
			for (const caption of change.captions) {
				lines.push(`"${caption.text.slice(0, 90)}"${captionWindow(caption)}`);
			}
		} else if (change.op === 'update-caption') {
			const bits = Object.entries(change.patch)
				.filter(([, value]) => value !== undefined)
				.map(([key, value]) => `${key} ${String(value)}`);
			lines.push(`Restyle ${change.id.slice(0, 8)}: ${bits.join(', ')}`);
		} else if (change.op === 'remove-captions') {
			lines.push(`Remove ${change.ids.length} caption${change.ids.length === 1 ? '' : 's'}`);
		} else if (change.op === 'post-caption') {
			lines.push(`Post caption: "${change.text.slice(0, 140)}"`);
		} else if (change.op === 'trim') {
			lines.push(
				`Trim ${change.startSec.toFixed(1)}s-${change.endSec.toFixed(1)}s${change.playbackRate ? ` at ${change.playbackRate}x` : ''}`
			);
		} else if (change.op === 'look') {
			lines.push(`Look: ${change.lookId}`);
		} else if (change.op === 'zoom') {
			for (const window of change.windows) {
				lines.push(
					`Zoom ${window.factor}x @${(window.startMs / 1000).toFixed(1)}-${(window.endMs / 1000).toFixed(1)}s`
				);
			}
		}
	}
	return lines;
}

/** Apply one proposal through the host, guarding against stale state. */
export function applyProposal(
	host: MemeToolHost,
	batch: StudioProposalBatch,
	baseHash: string
): { ok: true } | { ok: false; reason: string } {
	if (host.snapshot().hash !== baseHash) {
		return { ok: false, reason: 'The project changed since this suggestion was made.' };
	}
	return host.applyBatch(batch);
}
