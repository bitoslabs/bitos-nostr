import { describe, expect, it } from 'vitest';
import { applyProposal, buildProposal, describeBatch, runReadTool } from './meme';
import type { MemeToolHost, StudioSnapshot } from './host';

function snapshot(overrides: Partial<StudioSnapshot> = {}): StudioSnapshot {
	return {
		mediaKind: 'video',
		durationSec: 12,
		artboard: '9:16',
		look: 'none',
		trim: { startSec: 0, endSec: 12 },
		playbackRate: 1,
		captions: [
			{
				id: 'c1',
				text: 'first',
				x: 0.5,
				y: 0.5,
				size: 0.09,
				color: '#ffffff',
				font: 'impact',
				caps: false,
				stroke: true,
				bar: false
			}
		],
		counts: { sfx: 0, zoom: 0, fx: 0, speed: 0, layers: 0, drawings: 0 },
		templates: [{ id: 'classic', label: 'Classic', slots: 2 }],
		captionLimit: 12,
		post: { caption: '', hashtags: [], limit: 1000 },
		hash: 'h1',
		...overrides
	};
}

const captions = (...texts: string[]) => ({ captions: texts.map((text) => ({ text })) });

describe('read tools', () => {
	it('returns project state and captions', () => {
		const state = runReadTool('get_studio_state', snapshot());
		expect(state?.data).toMatchObject({ mediaKind: 'video', durationSec: 12, captionCount: 1 });
		const list = runReadTool('list_captions', snapshot());
		expect(list?.data).toEqual({ captions: snapshot().captions });
		expect(runReadTool('propose_captions', snapshot())).toBeNull();
	});
});

describe('propose_captions', () => {
	it('builds normalized captions and clamps to the 12-caption limit', () => {
		const result = buildProposal(
			'propose_captions',
			captions('one', 'two', 'three'),
			snapshot({ captions: [] })
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.kind).toBe('captions');
		expect(result.batch.destructive).toBe(false);
		const change = result.batch.changes[0];
		expect(change.op).toBe('add-captions');
		if (change.op !== 'add-captions') return;
		expect(change.captions).toHaveLength(3);
		expect(change.captions[0].text).toBe('one');
		expect(change.captions[0].font).toBe('impact');
	});

	it('refuses when the canvas is already full', () => {
		const full = Array.from({ length: 12 }, (_, index) => ({
			...snapshot().captions[0],
			id: `c${index}`
		}));
		const result = buildProposal(
			'propose_captions',
			captions('extra'),
			snapshot({ captions: full })
		);
		expect(result).toMatchObject({ ok: false });
	});

	it('replace mode ignores the existing count and is destructive', () => {
		const result = buildProposal(
			'propose_captions',
			{ mode: 'replace', ...captions('new') },
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes[0].op).toBe('set-captions');
		expect(result.batch.destructive).toBe(true);
	});

	it('converts caption seconds into visibility windows', () => {
		const result = buildProposal(
			'propose_captions',
			{ captions: [{ text: 'timed', startSec: 2, endSec: 4 }] },
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const change = result.batch.changes[0];
		if (change.op !== 'add-captions') throw new Error('expected captions');
		expect(change.captions[0]).toMatchObject({ startMs: 2000, endMs: 4000 });
	});

	it('rejects empty text', () => {
		expect(
			buildProposal('propose_captions', { captions: [{ text: '   ' }] }, snapshot())
		).toMatchObject({
			ok: false
		});
	});
});

describe('propose_caption_style', () => {
	it('targets one caption by id', () => {
		const result = buildProposal(
			'propose_caption_style',
			{ id: 'c1', color: '#fde047', caps: true },
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes).toEqual([
			{ op: 'update-caption', id: 'c1', patch: { color: '#fde047', caps: true } }
		]);
	});

	it('rejects unknown ids and empty patches', () => {
		expect(
			buildProposal('propose_caption_style', { id: 'nope', color: '#fff' }, snapshot())
		).toMatchObject({
			ok: false
		});
		expect(buildProposal('propose_caption_style', { id: 'c1' }, snapshot())).toMatchObject({
			ok: false
		});
	});

	it('all=true hits every caption', () => {
		const result = buildProposal('propose_caption_style', { all: true, bar: true }, snapshot());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes).toHaveLength(1);
	});

	it('drops invalid colors and sizes are clamped by the editor', () => {
		const result = buildProposal(
			'propose_caption_style',
			{ id: 'c1', color: 'red', size: 9 },
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const change = result.batch.changes[0];
		if (change.op !== 'update-caption') throw new Error('expected update');
		expect(change.patch.color).toBeUndefined();
		expect(change.patch.size).toBe(9); // clamped by the host's normalizer, not here
	});
});

describe('propose_remove_captions', () => {
	it('only keeps known ids and marks the batch destructive', () => {
		const result = buildProposal('propose_remove_captions', { ids: ['c1', 'ghost'] }, snapshot());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes).toEqual([{ op: 'remove-captions', ids: ['c1'] }]);
		expect(result.batch.destructive).toBe(true);
	});

	it('rejects when nothing matches', () => {
		expect(buildProposal('propose_remove_captions', { ids: ['ghost'] }, snapshot())).toMatchObject({
			ok: false
		});
	});
});

describe('propose_trim / look / zoom', () => {
	it('clamps the trim window to the clip', () => {
		const result = buildProposal('propose_trim', { startSec: -5, endSec: 99 }, snapshot());
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes[0]).toMatchObject({ op: 'trim', startSec: 0, endSec: 12 });
	});

	it('refuses trim on images', () => {
		expect(
			buildProposal('propose_trim', { startSec: 1, endSec: 2 }, snapshot({ mediaKind: 'image' }))
		).toMatchObject({ ok: false });
	});

	it('validates look ids', () => {
		expect(buildProposal('propose_look', { lookId: 'noir' }, snapshot()).ok).toBe(true);
		expect(buildProposal('propose_look', { lookId: 'nope' }, snapshot())).toMatchObject({
			ok: false
		});
	});

	it('normalizes zoom windows and refuses invalid ones', () => {
		const result = buildProposal(
			'propose_zoom',
			{ windows: [{ startSec: 1, endSec: 2, factor: 1.5 }] },
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const change = result.batch.changes[0];
		if (change.op !== 'zoom') throw new Error('expected zoom');
		expect(change.windows[0]).toMatchObject({ startMs: 1000, endMs: 2000, factor: 1.5, cx: 0.5 });

		expect(
			buildProposal(
				'propose_zoom',
				{ windows: [{ startSec: 2, endSec: 2, factor: 1 }] },
				snapshot()
			)
		).toMatchObject({ ok: false });
	});
});

describe('post draft tools', () => {
	it('reads the publish draft verbatim', () => {
		const post = {
			caption: 'ship it #memes',
			hashtags: ['memes'],
			limit: 1000
		};
		const read = runReadTool('get_post_draft', snapshot({ post }));
		expect(read?.data).toEqual(post);
		// Private recent-tag history is not part of the AI payload.
		expect(read?.data).not.toHaveProperty('recentHashtags');
	});

	it('fills a caption and appends only missing valid tags', () => {
		const result = buildProposal(
			'propose_post_caption',
			{
				text: 'when the edit lands before the idea',
				hashtags: ['Memes', '#pov', 'memes', 'no tag!']
			},
			snapshot()
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.kind).toBe('post');
		expect(result.batch.destructive).toBe(false);
		expect(result.batch.changes).toEqual([
			{
				op: 'post-caption',
				text: 'when the edit lands before the idea #memes #pov',
				base: ''
			}
		]);
	});

	it('append mode extends the draft and dedupes tags already in it', () => {
		const result = buildProposal(
			'propose_post_caption',
			{ mode: 'append', text: 'v2', hashtags: ['POV', 'memes'] },
			snapshot({
				post: { caption: 'ship it #memes', hashtags: ['memes'], limit: 1000 }
			})
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.batch.changes).toEqual([
			{ op: 'post-caption', text: 'ship it #memes v2 #pov', base: 'ship it #memes' }
		]);
	});

	it('keeps the caption within the composer limit', () => {
		const result = buildProposal(
			'propose_post_caption',
			{ text: 'x'.repeat(50), hashtags: ['memes'] },
			snapshot({ post: { caption: '', hashtags: [], limit: 20 } })
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const change = result.batch.changes[0];
		if (change.op !== 'post-caption') throw new Error('expected post caption');
		expect(change.text.length).toBeLessThanOrEqual(20);
		expect(change.text.endsWith('#memes')).toBe(true);
	});

	it('rejects empty and unchanged captions', () => {
		expect(buildProposal('propose_post_caption', { text: '  ' }, snapshot())).toMatchObject({
			ok: false
		});
		expect(
			buildProposal(
				'propose_post_caption',
				{ text: 'same' },
				snapshot({ post: { caption: 'same', hashtags: [], limit: 1000 } })
			)
		).toMatchObject({ ok: false });
	});

	it('describes the post caption line', () => {
		const built = buildProposal('propose_post_caption', { text: 'ship it' }, snapshot());
		if (!built.ok) throw new Error('expected proposal');
		expect(describeBatch(built.batch)).toEqual(['Post caption: "ship it"']);
	});
});

describe('applyProposal stale guard', () => {
	it('refuses a batch captured against a different state', () => {
		const host = {
			snapshot: () => snapshot({ hash: 'h2' }),
			applyBatch: () => ({ ok: true as const })
		} as unknown as MemeToolHost;
		const built = buildProposal('propose_look', { lookId: 'noir' }, snapshot());
		if (!built.ok) throw new Error('expected proposal');
		expect(applyProposal(host, built.batch, 'h1')).toEqual({
			ok: false,
			reason: 'The project changed since this suggestion was made.'
		});
	});
});

describe('describeBatch', () => {
	it('renders caption lines with timing', () => {
		const built = buildProposal(
			'propose_captions',
			{ captions: [{ text: 'ship it', startSec: 1, endSec: 3 }] },
			snapshot()
		);
		if (!built.ok) throw new Error('expected proposal');
		expect(describeBatch(built.batch)).toEqual(['"ship it" @1.0-3.0s']);
	});
});
