/**
 * Provider registry — one place that decides which adapter backs the panel.
 *
 * Built-in: the Bitdigo AI service (Nostr auth, credits, zero retention).
 * BYO: any OpenAI-compatible endpoint, billed by that vendor with the
 * creator's own key (device-local, never synced).
 */
import {
	AI_APP_ID,
	AI_APP_KEY,
	AI_AUTH_DOMAIN,
	AI_MOCK,
	AI_SERVICE_URL,
	AI_WORKSPACE_ID
} from '../config';
import { BdgoAuth } from '../auth';
import { BdgoAdapter } from './bdgo';
import { MockAdapter } from './mock';
import { OpenAiCompatAdapter } from './openai-compat';
import { AiError, type AiProviderAdapter } from './types';
import { aiSettings } from '../settings.svelte';
import { providerKeys } from '../provider-keys.svelte';

/** Shared auth so the JWT is reused across panel mounts and tricks. */
export const aiAuth = new BdgoAuth({
	baseUrl: AI_SERVICE_URL,
	appId: AI_APP_ID,
	domain: AI_AUTH_DOMAIN || undefined,
	workspaceId: AI_WORKSPACE_ID || undefined,
	appKey: AI_APP_KEY
});

/** The mock keeps per-order state, so it must be one instance per page. */
let mockAdapter: MockAdapter | null = null;

/** OpenRouter asks callers to identify themselves. */
function byoHeaders(id: string): Record<string, string> {
	if (id !== 'openrouter') return {};
	const origin = typeof location !== 'undefined' ? location.origin : 'https://bitos.space';
	return { 'HTTP-Referer': origin, 'X-Title': 'BitOS Meme Studio' };
}

export function createAdapter(): AiProviderAdapter {
	// Dev/test escape hatch: scripted tools, no account, no credits.
	if (AI_MOCK) return (mockAdapter ??= new MockAdapter());

	const id = aiSettings.providerId;
	if (id === 'bdgo') {
		return new BdgoAdapter({ auth: aiAuth, baseUrl: AI_SERVICE_URL });
	}

	const baseUrl = aiSettings.baseUrlFor(id);
	if (!baseUrl) {
		throw new AiError('auth_error', 'Add your provider base URL in Settings → Studio AI.', 0);
	}
	if (!providerKeys.get(id)) {
		throw new AiError(
			'auth_error',
			`Add your ${aiSettings.provider.label} API key in Settings → Studio AI.`,
			401
		);
	}

	return new OpenAiCompatAdapter({
		id,
		baseUrl,
		apiKey: () => providerKeys.get(id),
		model: () => aiSettings.modelFor(id),
		// `stream_options` is not universally supported by custom endpoints.
		supportsUsage: id !== 'custom',
		extraHeaders: () => byoHeaders(id)
	});
}
