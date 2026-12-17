/**
 * Studio AI preferences (per device).
 *
 * Only routing/preference data lives here — never provider keys. BYO keys
 * arrive with their adapter (next phase) and will be stored separately so the
 * NIP-78 settings backup never publishes them.
 */
import { browser } from '$app/environment';
import type { AiLang, AiProviderId, AiTier } from './transport/types';

export interface AiProviderOption {
	id: AiProviderId;
	label: string;
	description: string;
	icon: string;
	builtIn: boolean;
	/** False until the adapter ships — the UI shows "Coming next". */
	available: boolean;
}

export const AI_PROVIDERS: AiProviderOption[] = [
	{
		id: 'bdgo',
		label: 'Bitdigo AI',
		description: 'Built in · prepaid credits · zero retention',
		icon: 'i-lucide-sparkles',
		builtIn: true,
		available: true
	},
	{
		id: 'openai',
		label: 'OpenAI',
		description: 'Your own API key · billed by OpenAI',
		icon: 'i-lucide-hexagon',
		builtIn: false,
		available: true
	},
	{
		id: 'deepseek',
		label: 'DeepSeek',
		description: 'Your own API key · billed by DeepSeek',
		icon: 'i-lucide-brain',
		builtIn: false,
		available: true
	},
	{
		id: 'openrouter',
		label: 'OpenRouter',
		description: 'One key, many models',
		icon: 'i-lucide-waypoints',
		builtIn: false,
		available: true
	},
	{
		id: 'custom',
		label: 'Custom endpoint',
		description: 'Any OpenAI-compatible /chat/completions URL',
		icon: 'i-lucide-server',
		builtIn: false,
		available: true
	}
];

export const AI_TIER_OPTIONS: { id: AiTier; label: string; hint: string }[] = [
	{ id: 'fast', label: 'Fast', hint: 'Quick answers and short captions' },
	{ id: 'balanced', label: 'Balanced', hint: 'Better edits, still cheap' },
	{ id: 'reasoning', label: 'Reasoning', hint: 'Multi-step edits, costs more' }
];

/** Fallback list when the gateway `/v1/models` catalog has not been fetched yet. */
export const AI_MODEL_FALLBACK: { key: string; label: string }[] = [
	{ key: 'bitos-fast', label: 'BitOS Fast' },
	{ key: 'bitos-reasoning', label: 'BitOS Reasoning' }
];

/** Models from the legacy ai.bitdigo.com catalog map to the gateway fast tier. */
const LEGACY_BUILTIN_MODELS = new Set([
	'deepseek-v4.1-flash',
	'deepseek-v4-pro',
	'gpt-4o-mini',
	'gemini-2.0-flash'
]);

export const AI_DEFAULT_MODEL = AI_MODEL_FALLBACK[0].key;

/** Base URLs for the built-in BYO providers (custom uses the user's URL). */
export const AI_BYO_BASE_URL: Record<'openai' | 'deepseek' | 'openrouter', string> = {
	openai: 'https://api.openai.com/v1',
	deepseek: 'https://api.deepseek.com/v1',
	openrouter: 'https://openrouter.ai/api/v1'
};

export const AI_BYO_DEFAULT_MODEL: Record<'openai' | 'deepseek' | 'openrouter' | 'custom', string> =
	{
		openai: 'gpt-4o-mini',
		deepseek: 'deepseek-chat',
		openrouter: 'openai/gpt-4o-mini',
		custom: ''
	};

export interface AiPreferences {
	providerId: AiProviderId;
	model: string;
	tier: AiTier;
	/** Apply low-risk suggestions without an approval card (default off). */
	autoApply: boolean;
	/** Allow downscaled frames to be attached to vision requests (default off). */
	shareMedia: boolean;
	/** Allow a short audio clip to be sent for transcription (default off). */
	shareAudio: boolean;
	/** BYO model ids, per provider (keys live in provider-keys.svelte). */
	byoModels: Record<string, string>;
	/** Custom OpenAI-compatible base URL (must include /v1). */
	customBaseUrl: string;
}

const STORAGE_KEY = 'bitos:ai:settings';

const DEFAULTS: AiPreferences = {
	providerId: 'bdgo',
	model: AI_DEFAULT_MODEL,
	tier: 'fast',
	autoApply: false,
	shareMedia: false,
	shareAudio: false,
	byoModels: {},
	customBaseUrl: ''
};

/** Tolerant parser — unknown/invalid fields fall back to defaults. */
export function parseAiPreferences(raw: string | null): AiPreferences {
	if (!raw) return { ...DEFAULTS, byoModels: {} };
	try {
		const data = JSON.parse(raw) as Partial<AiPreferences>;
		const provider = AI_PROVIDERS.some((option) => option.id === data.providerId)
			? (data.providerId as AiProviderId)
			: DEFAULTS.providerId;
		const tier = AI_TIER_OPTIONS.some((option) => option.id === data.tier)
			? (data.tier as AiTier)
			: DEFAULTS.tier;
		const models: Record<string, string> = {};
		if (data.byoModels && typeof data.byoModels === 'object') {
			for (const [key, value] of Object.entries(data.byoModels)) {
				if (typeof value === 'string' && value.trim()) models[key] = value.trim();
			}
		}
		const savedModel = typeof data.model === 'string' ? data.model.trim() : '';
		return {
			providerId: provider,
			model:
				!savedModel || (provider === 'bdgo' && LEGACY_BUILTIN_MODELS.has(savedModel))
					? DEFAULTS.model
					: savedModel,
			tier,
			autoApply: data.autoApply === true,
			shareMedia: data.shareMedia === true,
			shareAudio: data.shareAudio === true,
			byoModels: models,
			customBaseUrl: typeof data.customBaseUrl === 'string' ? data.customBaseUrl.trim() : ''
		};
	} catch {
		return { ...DEFAULTS, byoModels: {} };
	}
}

class AiSettingsStore {
	providerId = $state<AiProviderId>(DEFAULTS.providerId);
	model = $state<string>(DEFAULTS.model);
	tier = $state<AiTier>(DEFAULTS.tier);
	autoApply = $state(false);
	shareMedia = $state(false);
	shareAudio = $state(false);
	byoModels = $state<Record<string, string>>({});
	customBaseUrl = $state('');

	constructor() {
		if (!browser) return;
		let raw: string | null = null;
		try {
			raw = localStorage.getItem(STORAGE_KEY);
		} catch {
			/* storage blocked — keep defaults */
		}
		const saved = parseAiPreferences(raw);
		this.providerId = saved.providerId;
		this.model = saved.model;
		this.tier = saved.tier;
		this.autoApply = saved.autoApply;
		this.shareMedia = saved.shareMedia;
		this.shareAudio = saved.shareAudio;
		this.byoModels = saved.byoModels;
		this.customBaseUrl = saved.customBaseUrl;
	}

	get provider(): AiProviderOption {
		return AI_PROVIDERS.find((option) => option.id === this.providerId) ?? AI_PROVIDERS[0];
	}

	get isBuiltIn(): boolean {
		return this.provider.builtIn;
	}

	get modelLabel(): string {
		if (this.providerId === 'bdgo') {
			return AI_MODEL_FALLBACK.find((option) => option.key === this.model)?.label ?? this.model;
		}
		return this.modelFor(this.providerId);
	}

	/** Effective model id for a provider (built-in uses the registry key). */
	modelFor(id: AiProviderId): string {
		if (id === 'bdgo') return this.model;
		const saved = this.byoModels[id]?.trim();
		if (saved) return saved;
		return id === 'custom' ? '' : AI_BYO_DEFAULT_MODEL[id];
	}

	/** Base URL for a provider; custom endpoints come from preferences. */
	baseUrlFor(id: AiProviderId): string {
		if (id === 'custom') return this.customBaseUrl.trim().replace(/\/+$/, '');
		if (id === 'bdgo') return '';
		return AI_BYO_BASE_URL[id];
	}

	setProvider(id: AiProviderId): void {
		if (this.providerId === id) return;
		this.providerId = id;
		this.persist();
	}

	setModel(model: string): void {
		this.model = model;
		this.persist();
	}

	setByoModel(id: AiProviderId, model: string): void {
		this.byoModels = { ...this.byoModels, [id]: model };
		this.persist();
	}

	setCustomBaseUrl(url: string): void {
		this.customBaseUrl = url;
		this.persist();
	}

	setTier(tier: AiTier): void {
		this.tier = tier;
		this.persist();
	}

	setAutoApply(value: boolean): void {
		this.autoApply = value;
		this.persist();
	}

	setShareMedia(value: boolean): void {
		this.shareMedia = value;
		this.persist();
	}

	setShareAudio(value: boolean): void {
		this.shareAudio = value;
		this.persist();
	}

	reset(): void {
		this.providerId = DEFAULTS.providerId;
		this.model = DEFAULTS.model;
		this.tier = DEFAULTS.tier;
		this.autoApply = DEFAULTS.autoApply;
		this.shareMedia = DEFAULTS.shareMedia;
		this.shareAudio = DEFAULTS.shareAudio;
		this.byoModels = {};
		this.customBaseUrl = DEFAULTS.customBaseUrl;
		this.persist();
	}

	private persist(): void {
		if (!browser) return;
		try {
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({
					providerId: this.providerId,
					model: this.model,
					tier: this.tier,
					autoApply: this.autoApply,
					shareMedia: this.shareMedia,
					shareAudio: this.shareAudio,
					byoModels: this.byoModels,
					customBaseUrl: this.customBaseUrl
				} satisfies AiPreferences)
			);
		} catch {
			/* storage blocked — preferences stay in memory */
		}
	}
}

export const aiSettings = new AiSettingsStore();

/** The service only accepts lo/th/en — map the device locale onto them. */
export function resolveAiLang(): AiLang {
	if (!browser) return 'en';
	const tag = (navigator.language || 'en').toLowerCase();
	if (tag.startsWith('lo')) return 'lo';
	if (tag.startsWith('th')) return 'th';
	return 'en';
}
