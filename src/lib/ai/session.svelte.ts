/**
 * One Studio AI conversation: transcript items for the panel, the message
 * history sent to the provider, and the client-side tool loop.
 *
 * The service executes nothing: on `tool_call` we run the tool locally (read
 * tools immediately, `propose_*` behind an approval card), then re-post the
 * full history. Every hop is billed separately, so the loop is capped.
 */
import { AI_ENABLED } from './config';
import { aiApprovals } from './approval.svelte';
import { aiConsent } from './consent-state.svelte';
import { consentAllows, restoreMemeAiConsent, revokeCloudAi } from './consent';
import { mcpRegistry } from './mcp/registry.svelte';
import { findSecrets, redactForProvider } from './redact';
import { aiSettings, resolveAiLang } from './settings.svelte';
import { aiAuth, createAdapter } from './transport/registry';
import {
	AiError,
	type AiChatMessage,
	type AiProviderAdapter,
	type AiToolCall,
	type AiToolDefinition
} from './transport/types';
import type { MemeToolHost } from './tools/host';
import { STUDIO_TOOL_DEFINITIONS, applyProposal, buildProposal, runReadTool } from './tools/meme';

export interface AiChatItem {
	id: string;
	role: 'user' | 'assistant' | 'tool';
	text: string;
	status: 'streaming' | 'done' | 'error' | 'stopped';
	/** Machine-readable failure code (`payment_required`, `auth_error`, …). */
	code?: string;
	/** A frame was attached to this user turn (media scope). */
	attachedFrame?: boolean;
	/** Tool chip label + outcome. */
	toolName?: string;
	toolStatus?: 'running' | 'ok' | 'error' | 'waiting';
}

const MAX_HISTORY = 96; // service cap is 100 messages per request
const MAX_HOPS = 6;

let consentRestored = false;

function newId(): string {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
	return `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseArguments(raw: string): Record<string, unknown> | null {
	if (!raw.trim()) return {};
	try {
		const parsed = JSON.parse(raw) as unknown;
		return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

class AiSessionStore {
	items = $state<AiChatItem[]>([]);
	sending = $state(false);
	/** Latest known credit balance (built-in provider only). */
	balanceUnits = $state<string | null>(null);
	/** Credits spent in this conversation. */
	spentUnits = $state(0);
	needsTopUp = $state(false);
	/** True when the last failure was an auth/sign-in problem. */
	needsSignIn = $state(false);

	private history: AiChatMessage[] = [];
	private controller: AbortController | null = null;

	/** Restore the persisted consent grant once per page load. */
	ensureConsent(): void {
		if (consentRestored) return;
		consentRestored = true;
		restoreMemeAiConsent();
	}

	get empty(): boolean {
		return this.items.length === 0;
	}

	async send(rawText: string, context = '', host?: MemeToolHost): Promise<void> {
		const text = rawText.trim();
		if (!text || this.sending) return;

		this.ensureConsent();
		this.needsTopUp = false;
		this.needsSignIn = false;

		if (!AI_ENABLED) {
			this.fail('The assistant is turned off in this build.', 'ai_disabled');
			return;
		}
		if (!consentAllows(aiSettings.providerId)) {
			this.fail('Allow cloud AI before sending a message.', 'consent_required');
			return;
		}

		const redacted = redactForProvider(text);
		if (findSecrets(redacted).length) {
			this.fail('That message looks like it contains a secret key.', 'secret_detected');
			return;
		}

		// Media scope: attach a small frame so "what is in this clip?" works.
		const wantsFrame = host !== undefined && aiSettings.shareMedia && aiConsent.state.scopes.media;
		const frame = wantsFrame ? await host.captureFrame(512) : null;
		const userContent: AiChatMessage['content'] = frame
			? [
					{ type: 'text', text: redacted.text },
					{ type: 'image', imageUrl: frame, mimeType: 'image/jpeg' }
				]
			: redacted.text;

		this.items.push({
			id: newId(),
			role: 'user',
			text: redacted.text,
			status: 'done',
			attachedFrame: Boolean(frame)
		});
		this.history.push({ role: 'user', content: userContent });
		this.trimHistory();

		this.controller = new AbortController();
		this.sending = true;

		try {
			await this.runTurn(context, host, this.controller.signal);
		} catch (error) {
			const aborted = this.controller?.signal.aborted === true;
			if (!aborted) {
				const aiError = error instanceof AiError ? error : null;
				this.fail(
					aiError?.message || (error instanceof Error ? error.message : 'The request failed.'),
					aiError?.code ?? 'network_error'
				);
				if (aiError?.code === 'payment_required') this.needsTopUp = true;
				if (aiError?.code === 'auth_error') this.needsSignIn = true;
				// A failed turn does not stay in history.
				if (this.history.at(-1)?.role === 'user') this.history.pop();
			}
		} finally {
			this.sending = false;
			this.controller = null;
		}
	}

	stop(): void {
		aiApprovals.cancel();
		this.controller?.abort();
	}

	/** Clear the conversation; consent stays granted. */
	clear(): void {
		this.stop();
		aiApprovals.cancel();
		this.items = [];
		this.history = [];
		this.spentUnits = 0;
		this.needsTopUp = false;
		this.needsSignIn = false;
	}

	/** Revoke cloud AI and drop everything that depended on it. */
	revoke(): void {
		this.clear();
		// Best effort: also revoke the service-side refresh session.
		void aiAuth.logout();
		revokeCloudAi();
	}

	private async runTurn(context: string, host: MemeToolHost | undefined, signal: AbortSignal) {
		const adapter = createAdapter();
		// External MCP servers are connected lazily, once per turn.
		if (mcpRegistry.hasServers) await mcpRegistry.ensureReady();
		const tools: AiToolDefinition[] = [
			...(host ? STUDIO_TOOL_DEFINITIONS : []),
			...mcpRegistry.toolDefinitions()
		];

		for (let hop = 0; hop < MAX_HOPS; hop += 1) {
			const bubble: AiChatItem = {
				id: newId(),
				role: 'assistant',
				text: '',
				status: 'streaming'
			};
			this.items.push(bubble);
			// Hold the reactive proxy, not the raw object.
			const liveBubble = this.items[this.items.length - 1];

			let answer = '';
			const calls: AiToolCall[] = [];

			const request = {
				messages: this.history,
				lang: resolveAiLang(),
				model: aiSettings.model || undefined,
				tier: aiSettings.tier,
				zeroRetention: true,
				// Compact project summary, capped below the service's 8 KB limit.
				context: context ? redactForProvider(context.slice(0, 6000)).text : undefined,
				...(tools.length ? { tools } : {})
			};

			for await (const event of adapter.chat(request, signal)) {
				if (event.type === 'delta') {
					answer += event.text;
					liveBubble.text = answer;
				} else if (event.type === 'usage') {
					const cost = Number(event.costUnits);
					if (Number.isFinite(cost)) this.spentUnits += cost;
					if (event.balanceUnits) this.balanceUnits = event.balanceUnits;
				} else if (event.type === 'error') {
					throw new AiError(event.code, event.message);
				} else if (event.type === 'tool_call') {
					calls.push(event.call);
				}
			}

			if (signal.aborted) {
				liveBubble.status = 'stopped';
				if (answer.trim()) this.history.push({ role: 'assistant', content: answer });
				return;
			}

			if (!calls.length) {
				liveBubble.status = 'done';
				if (answer.trim()) this.history.push({ role: 'assistant', content: answer });
				else this.items = this.items.filter((item) => item.id !== bubble.id);
				return;
			}

			// Tool hop: keep visible text, drop an empty bubble.
			if (!answer.trim()) this.items = this.items.filter((item) => item.id !== bubble.id);
			else liveBubble.status = 'done';
			this.history.push({ role: 'assistant', content: answer, toolCalls: calls });

			for (const call of calls) {
				const chip: AiChatItem = {
					id: newId(),
					role: 'tool',
					text: this.toolLabel(call.name),
					status: 'done',
					toolName: call.name,
					toolStatus: 'running'
				};
				this.items.push(chip);
				const liveChip = this.items[this.items.length - 1];

				const result = await this.runTool(call, adapter, host);
				liveChip.toolStatus = result.failed ? 'error' : 'ok';
				liveChip.status = result.failed ? 'error' : 'done';
				this.history.push({
					role: 'tool',
					toolCallId: call.id,
					name: call.name,
					content: JSON.stringify(result.payload)
				});
			}

			this.trimHistory();
		}

		this.fail('The assistant used too many steps — try a smaller request.', 'too_many_steps');
	}

	private async runTool(
		call: AiToolCall,
		adapter: AiProviderAdapter,
		host?: MemeToolHost
	): Promise<{ failed: boolean; payload: unknown }> {
		if (!host) return { failed: true, payload: { error: 'Tools are unavailable.' } };
		const args = parseArguments(call.arguments);
		if (!args) return { failed: true, payload: { error: 'invalid_arguments' } };

		const snapshot = host.snapshot();
		const read = runReadTool(call.name, snapshot);
		if (read) return { failed: false, payload: read.data };

		if (call.name.startsWith('mcp_')) return this.runMcpTool(call, args);

		if (call.name === 'transcribe_clip') return this.runTranscribe(args, adapter, host);

		const proposal = buildProposal(call.name, args, snapshot);
		if (!proposal.ok) return { failed: true, payload: { error: proposal.error } };

		const autoApply =
			aiSettings.autoApply &&
			!proposal.batch.destructive &&
			proposal.batch.kind === 'captions' &&
			proposal.batch.changes.every((change) => change.op === 'add-captions');

		if (autoApply) {
			const applied = applyProposal(host, proposal.batch, snapshot.hash);
			return {
				failed: !applied.ok,
				payload: applied.ok
					? { status: 'applied', title: proposal.batch.title }
					: { status: 'expired', reason: applied.reason }
			};
		}

		const decision = await aiApprovals.offer(call.id, proposal.batch, host);
		return {
			failed: decision === 'expired',
			payload:
				decision === 'applied'
					? { status: 'applied', title: proposal.batch.title }
					: { status: decision }
		};
	}

	/** Speech-to-text is the only path that sends audio; scope checked here. */
	private async runTranscribe(
		args: Record<string, unknown>,
		adapter: AiProviderAdapter,
		host: MemeToolHost
	): Promise<{ failed: boolean; payload: unknown }> {
		if (!aiConsent.state.scopes.audio) {
			return {
				failed: true,
				payload: {
					error: 'audio_scope_disabled',
					message:
						'Audio sharing for AI is off. Enable it in Settings → Studio AI to transcribe this clip.'
				}
			};
		}
		if (!adapter.transcribe) {
			return { failed: true, payload: { error: 'transcribe_unavailable' } };
		}
		const clip = await host.extractAudioClip();
		if (!clip) {
			return {
				failed: true,
				payload: { error: 'no_audio', message: 'This media has no decodable audio track.' }
			};
		}
		const requested = typeof args.lang === 'string' ? args.lang : undefined;
		const lang =
			requested === 'lo' || requested === 'th' || requested === 'en' ? requested : resolveAiLang();
		const result = await adapter.transcribe({
			audioBase64: clip.base64,
			mimeType: clip.mimeType,
			fileName: clip.fileName,
			lang
		});
		const text = result.text.trim();
		if (!text) return { failed: true, payload: { error: 'empty_transcript' } };
		return {
			failed: false,
			payload: { transcript: text, durationSec: Math.round(clip.durationSec * 10) / 10 }
		};
	}

	/** External MCP tools: read-only hints auto-run, everything else asks. */
	private async runMcpTool(
		call: AiToolCall,
		args: Record<string, unknown>
	): Promise<{ failed: boolean; payload: unknown }> {
		const tool = mcpRegistry.toolByNamespaced(call.name);
		if (!tool) {
			return { failed: true, payload: { error: 'unknown_mcp_tool' } };
		}
		if (!tool.readOnly || tool.destructive) {
			const decision = await aiApprovals.offerTool({
				callId: call.id,
				serverName: tool.serverName,
				toolName: tool.name,
				args,
				destructive: tool.destructive
			});
			if (decision !== 'approved') {
				return { failed: true, payload: { status: 'rejected' } };
			}
		}
		try {
			const result = await mcpRegistry.callTool(call.name, args);
			if (result.isError) {
				return {
					failed: true,
					payload: { error: 'mcp_tool_error', content: result.text.slice(0, 4000) }
				};
			}
			return { failed: false, payload: { content: result.text.slice(0, 12_000) } };
		} catch (error) {
			return {
				failed: true,
				payload: {
					error: 'mcp_error',
					message: error instanceof Error ? error.message : 'MCP call failed'
				}
			};
		}
	}

	private toolLabel(name: string): string {
		if (name.startsWith('mcp_')) {
			const tool = mcpRegistry.toolByNamespaced(name);
			return tool ? `${tool.serverName} · ${tool.name}` : 'External tool';
		}
		if (name === 'transcribe_clip') return 'Transcribing the clip';
		if (name === 'get_studio_state') return 'Reading the project';
		if (name === 'list_captions') return 'Reading captions';
		if (name === 'list_templates') return 'Reading templates';
		if (name === 'get_post_draft') return 'Reading the post draft';
		if (name === 'propose_post_caption') return 'Proposed a post caption';
		if (name === 'propose_captions') return 'Proposed captions';
		if (name === 'propose_caption_style') return 'Proposed a restyle';
		if (name === 'propose_remove_captions') return 'Proposed removing captions';
		if (name === 'propose_trim') return 'Proposed a trim';
		if (name === 'propose_look') return 'Proposed a look';
		if (name === 'propose_zoom') return 'Proposed zoom punches';
		return name;
	}

	private fail(message: string, code: string): void {
		this.items.push({ id: newId(), role: 'assistant', text: message, status: 'error', code });
	}

	/** Keep the tail of the conversation, starting on a user message. */
	private trimHistory(): void {
		if (this.history.length <= MAX_HISTORY) return;
		const start = this.history.length - MAX_HISTORY;
		let cut = start;
		while (cut < this.history.length && this.history[cut].role !== 'user') cut += 1;
		this.history = this.history.slice(cut);
	}
}

export const aiSession = new AiSessionStore();
