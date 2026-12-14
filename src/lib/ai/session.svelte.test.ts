import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiStreamEvent } from './transport/types';
import type { MemeToolHost, StudioSnapshot } from './tools/host';
import { allowCloudAi, revokeCloudAi } from './consent';

const scripted = vi.hoisted(() => [] as AiStreamEvent[][]);
const requests = vi.hoisted(() => [] as Record<string, unknown>[]);
const transcribeInputs = vi.hoisted(() => [] as Record<string, unknown>[]);
const mcpState = vi.hoisted(() => ({
	readOnly: false,
	destructive: false,
	calls: [] as Array<{ name: string; args: Record<string, unknown> }>
}));

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_AI_ENABLED: 'true', PUBLIC_AI_SERVICE_URL: 'https://ai.test' }
}));

vi.mock('./mcp/registry.svelte', () => ({
	mcpRegistry: {
		hasServers: true,
		ensureReady: async () => {},
		toolDefinitions: () => [
			{
				name: 'mcp_lab_gen',
				description: 'Generate with the lab',
				parameters: { type: 'object', properties: {} }
			}
		],
		toolByNamespaced: (name: string) =>
			name === 'mcp_lab_gen'
				? {
						serverId: 's1',
						serverName: 'Lab',
						name: 'gen',
						namespaced: 'mcp_lab_gen',
						description: 'Generate with the lab',
						inputSchema: { type: 'object' },
						readOnly: mcpState.readOnly,
						destructive: mcpState.destructive
					}
				: undefined,
		callTool: async (name: string, args: Record<string, unknown>) => {
			mcpState.calls.push({ name, args });
			return { text: 'generated image', isError: false };
		}
	}
}));

vi.mock('./transport/registry', () => ({
	aiAuth: { logout: vi.fn(async () => {}) },
	createAdapter: () => ({
		id: 'bdgo' as const,
		listModels: async () => [],
		balance: async () => undefined,
		transcribe: async (request: Record<string, unknown>) => {
			transcribeInputs.push(request);
			return { text: 'hello from the clip' };
		},
		chat: async function* (request: Record<string, unknown>) {
			// Snapshot: the session mutates its history after the yield loop.
			requests.push({
				...request,
				messages: JSON.parse(JSON.stringify(request.messages ?? []))
			});
			const events = scripted.shift() ?? [];
			for (const event of events) yield event;
		}
	})
}));

const { aiSession } = await import('./session.svelte');
const { aiSettings } = await import('./settings.svelte');
const { aiApprovals } = await import('./approval.svelte');

function snapshot(): StudioSnapshot {
	return {
		mediaKind: 'video',
		durationSec: 10,
		artboard: '9:16',
		look: 'none',
		trim: { startSec: 0, endSec: 10 },
		playbackRate: 1,
		captions: [],
		counts: { sfx: 0, zoom: 0, fx: 0, speed: 0, layers: 0, drawings: 0 },
		templates: [],
		captionLimit: 12,
		post: { caption: '', hashtags: [], limit: 1000 },
		hash: 'h1'
	};
}

function hostWithSpy() {
	const applyBatch = vi.fn(() => ({ ok: true as const }));
	const captureFrame = vi.fn(async () => 'data:image/jpeg;base64,frame');
	const extractAudioClip = vi.fn(async () => ({
		base64: 'UklGRg==',
		mimeType: 'audio/wav',
		fileName: 'clip.wav',
		durationSec: 2
	}));
	const host: MemeToolHost = {
		snapshot,
		applyBatch,
		previewBatch: vi.fn(),
		clearPreview: vi.fn(),
		captureFrame,
		extractAudioClip
	};
	return { host, applyBatch, captureFrame, extractAudioClip };
}

async function until(check: () => boolean, label: string) {
	for (let i = 0; i < 100; i += 1) {
		if (check()) return;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error(`timed out waiting for ${label}`);
}

beforeEach(() => {
	scripted.length = 0;
	requests.length = 0;
	transcribeInputs.length = 0;
	mcpState.readOnly = false;
	mcpState.destructive = false;
	mcpState.calls.length = 0;
	aiSession.clear();
	aiSettings.setShareMedia(false);
	aiSettings.setShareAudio(false);
	revokeCloudAi();
	allowCloudAi('bdgo');
});

describe('Studio AI tool loop', () => {
	it('executes a read tool and answers with the follow-up hop', async () => {
		scripted.push([
			{ type: 'tool_call', call: { id: 'call-1', name: 'get_studio_state', arguments: '{}' } },
			{
				type: 'usage',
				costUnits: '1',
				balanceUnits: '9',
				model: 'm',
				provider: 'p',
				freeTier: false,
				promptTokens: 1,
				completionTokens: 1
			},
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Your clip is 10s long.' }, { type: 'done' }]);

		const { host } = hostWithSpy();
		await aiSession.send('what is this clip?', '', host);

		expect(requests).toHaveLength(2);
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(second.at(-2)).toMatchObject({ role: 'assistant' });
		expect(second.at(-1)).toMatchObject({ role: 'tool', name: 'get_studio_state' });
		const toolResult = JSON.parse(String(second.at(-1)!.content));
		expect(toolResult.mediaKind).toBe('video');

		const assistant = aiSession.items.filter((item) => item.role === 'assistant').at(-1);
		expect(assistant?.text).toBe('Your clip is 10s long.');
		expect(aiSession.spentUnits).toBe(1);
	});

	it('waits for approval, then applies the batch and reports it back', async () => {
		scripted.push([
			{
				type: 'tool_call',
				call: {
					id: 'call-2',
					name: 'propose_captions',
					arguments: JSON.stringify({ captions: [{ text: 'ship it' }] })
				}
			},
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Added.' }, { type: 'done' }]);

		const { host, applyBatch } = hostWithSpy();
		const turn = aiSession.send('add a caption', '', host);

		await until(() => aiApprovals.pending !== null, 'approval card');
		expect(aiApprovals.pending?.batch.title).toBe('Add 1 caption');
		expect(applyBatch).not.toHaveBeenCalled();

		aiApprovals.apply();
		await turn;

		expect(applyBatch).toHaveBeenCalledTimes(1);
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toMatchObject({ status: 'applied' });
	});

	it('sends rejected back to the model without touching the project', async () => {
		scripted.push([
			{
				type: 'tool_call',
				call: {
					id: 'call-3',
					name: 'propose_trim',
					arguments: JSON.stringify({ startSec: 1, endSec: 4 })
				}
			},
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Okay, kept the full clip.' }, { type: 'done' }]);

		const { host, applyBatch } = hostWithSpy();
		const turn = aiSession.send('trim it', '', host);
		await until(() => aiApprovals.pending !== null, 'approval card');
		aiApprovals.reject();
		await turn;

		expect(applyBatch).not.toHaveBeenCalled();
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toMatchObject({ status: 'rejected' });
	});

	it('surfaces an invalid-argument tool call as an error result, not a crash', async () => {
		scripted.push([
			{
				type: 'tool_call',
				call: { id: 'call-4', name: 'propose_captions', arguments: '{not json' }
			},
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'I could not build that.' }, { type: 'done' }]);

		const { host } = hostWithSpy();
		await aiSession.send('add captions', '', host);

		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toEqual({ error: 'invalid_arguments' });
	});

	it('stops after the hop cap', async () => {
		for (let i = 0; i < 8; i += 1) {
			scripted.push([
				{ type: 'tool_call', call: { id: `c${i}`, name: 'get_studio_state', arguments: '{}' } },
				{ type: 'done' }
			]);
		}
		const { host } = hostWithSpy();
		await aiSession.send('loop forever', '', host);
		expect(requests.length).toBe(6);
		const last = aiSession.items.at(-1);
		expect(last?.code).toBe('too_many_steps');
	});

	it('attaches a frame only when the media scope is on', async () => {
		aiSettings.setShareMedia(true);
		allowCloudAi('bdgo', { media: true, audio: false });
		scripted.push([{ type: 'delta', text: 'ok' }, { type: 'done' }]);

		const { host, captureFrame } = hostWithSpy();
		await aiSession.send('what is on screen?', '', host);

		expect(captureFrame).toHaveBeenCalledWith(512);
		const first = requests[0].messages as Array<Record<string, unknown>>;
		const content = first[0].content as Array<Record<string, unknown>>;
		expect(Array.isArray(content)).toBe(true);
		expect(content[1]).toMatchObject({ type: 'image' });
		expect(String(content[1].imageUrl)).toContain('data:image/jpeg');
		expect(aiSession.items[0].attachedFrame).toBe(true);
	});

	it('does not attach a frame when the scope is off, even if the setting is on', async () => {
		aiSettings.setShareMedia(true); // intent, no grant scope
		scripted.push([{ type: 'delta', text: 'ok' }, { type: 'done' }]);

		const { host, captureFrame } = hostWithSpy();
		await aiSession.send('what is on screen?', '', host);

		expect(captureFrame).not.toHaveBeenCalled();
		const first = requests[0].messages as Array<Record<string, unknown>>;
		expect(typeof first[0].content).toBe('string');
	});

	it('refuses transcribe_clip without the audio scope', async () => {
		scripted.push([
			{ type: 'tool_call', call: { id: 'tr-1', name: 'transcribe_clip', arguments: '{}' } },
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Enable audio sharing first.' }, { type: 'done' }]);

		const { host, extractAudioClip } = hostWithSpy();
		await aiSession.send('caption from the audio', '', host);

		expect(extractAudioClip).not.toHaveBeenCalled();
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toMatchObject({
			error: 'audio_scope_disabled'
		});
	});

	it('transcribes with the audio scope and returns the transcript to the model', async () => {
		allowCloudAi('bdgo', { media: false, audio: true });
		scripted.push([
			{ type: 'tool_call', call: { id: 'tr-2', name: 'transcribe_clip', arguments: '{}' } },
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Here are captions.' }, { type: 'done' }]);

		const { host, extractAudioClip } = hostWithSpy();
		await aiSession.send('caption from the audio', '', host);

		expect(extractAudioClip).toHaveBeenCalledTimes(1);
		expect(transcribeInputs[0]).toMatchObject({ mimeType: 'audio/wav', fileName: 'clip.wav' });
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toMatchObject({
			transcript: 'hello from the clip'
		});
	});

	it('runs a read-only MCP tool without asking', async () => {
		mcpState.readOnly = true;
		scripted.push([
			{ type: 'tool_call', call: { id: 'm1', name: 'mcp_lab_gen', arguments: '{"prompt":"cat"}' } },
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Here is your image.' }, { type: 'done' }]);

		const { host } = hostWithSpy();
		await aiSession.send('generate a cat', '', host);

		expect(aiApprovals.pendingTool).toBeNull();
		expect(mcpState.calls).toEqual([{ name: 'mcp_lab_gen', args: { prompt: 'cat' } }]);
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toEqual({ content: 'generated image' });
	});

	it('waits for Run before calling a non-read-only MCP tool', async () => {
		scripted.push([
			{ type: 'tool_call', call: { id: 'm2', name: 'mcp_lab_gen', arguments: '{"prompt":"dog"}' } },
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Done.' }, { type: 'done' }]);

		const { host } = hostWithSpy();
		const turn = aiSession.send('generate a dog', '', host);
		await until(() => aiApprovals.pendingTool !== null, 'tool approval');
		expect(mcpState.calls).toHaveLength(0);
		expect(aiApprovals.pendingTool?.serverName).toBe('Lab');

		aiApprovals.approveTool();
		await turn;

		expect(mcpState.calls).toHaveLength(1);
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toEqual({ content: 'generated image' });
	});

	it('reports a rejected MCP tool back to the model', async () => {
		scripted.push([
			{ type: 'tool_call', call: { id: 'm3', name: 'mcp_lab_gen', arguments: '{}' } },
			{ type: 'done' }
		]);
		scripted.push([{ type: 'delta', text: 'Okay, skipped.' }, { type: 'done' }]);

		const { host } = hostWithSpy();
		const turn = aiSession.send('generate', '', host);
		await until(() => aiApprovals.pendingTool !== null, 'tool approval');
		aiApprovals.rejectTool();
		await turn;

		expect(mcpState.calls).toHaveLength(0);
		const second = requests[1].messages as Array<Record<string, unknown>>;
		expect(JSON.parse(String(second.at(-1)!.content))).toEqual({ status: 'rejected' });
	});
});
