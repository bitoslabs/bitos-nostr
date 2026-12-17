<script lang="ts">
	/**
	 * Settings → Studio AI.
	 *
	 * Device-local preferences, the consent grant, and BYO provider keys.
	 * Keys live in `provider-keys.svelte.ts` (device/session storage) and are
	 * deliberately excluded from the NIP-78 encrypted settings backup.
	 */
	import { untrack } from 'svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import SectionCard from '$lib/components/settings/SectionCard.svelte';
	import { aiBilling } from '$lib/ai/billing.svelte';
	import { AI_CONSOLE_URL, AI_ENABLED, AI_SERVICE_URL } from '$lib/ai/config';
	import { allowCloudAi, setConsentScope } from '$lib/ai/consent';
	import { aiConsent } from '$lib/ai/consent-state.svelte';
	import { providerKeys } from '$lib/ai/provider-keys.svelte';
	import { mcpRegistry } from '$lib/ai/mcp/registry.svelte';
	import { aiSession } from '$lib/ai/session.svelte';
	import {
		AI_MODEL_FALLBACK,
		AI_PROVIDERS,
		AI_TIER_OPTIONS,
		aiSettings
	} from '$lib/ai/settings.svelte';
	import { createAdapter } from '$lib/ai/transport/registry';
	import type { AiTier } from '$lib/ai/transport/types';
	import { identity } from '$lib/nostr/identity.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	const consent = $derived(aiConsent.state);
	const allowed = $derived(aiConsent.covers(aiSettings.providerId));
	const me = $derived(identity.current);
	const provider = $derived(aiSettings.provider);

	let keyDraft = $state('');
	let rememberKey = $state(true);
	let revealKey = $state(false);
	let testState = $state<'idle' | 'testing' | 'ok' | 'error'>('idle');
	let testMessage = $state('');
	let creditsBusy = $state(false);
	let creditsError = $state('');
	let loadedCreditsKey = '';

	function formatCredits(value: string | null | undefined): string {
		const amount = Number(value ?? 0);
		return Number.isFinite(amount) ? amount.toLocaleString() : (value ?? '—');
	}

	async function refreshCredits() {
		if (creditsBusy || !provider.builtIn || !me) return;
		creditsBusy = true;
		creditsError = '';
		try {
			const [balanceResult] = await Promise.allSettled([
				(async () => {
					const balance = await createAdapter().balance?.();
					if (balance) aiSession.balanceUnits = balance.balanceUnits;
				})(),
				aiBilling.loadGifts()
			]);
			if (balanceResult.status === 'rejected') {
				const err = balanceResult.reason;
				creditsError = err instanceof Error ? err.message : 'Could not load credit balance.';
			}
		} finally {
			creditsBusy = false;
		}
	}

	// Load balance and gifts once per signed-in account when the built-in provider is active.
	$effect(() => {
		const pubkey = me?.pk ?? '';
		const builtIn = provider.builtIn;
		if (!builtIn || !pubkey) {
			loadedCreditsKey = '';
			return;
		}
		const key = `${pubkey}:${aiSettings.providerId}`;
		if (loadedCreditsKey === key) return;
		loadedCreditsKey = key;
		untrack(() => void refreshCredits());
	});

	let mcpName = $state('');
	let mcpUrl = $state('');
	let mcpToken = $state('');
	let mcpError = $state('');

	function addMcpServer() {
		mcpError = '';
		const result = mcpRegistry.addServer({
			name: mcpName,
			url: mcpUrl,
			token: mcpToken
		});
		if ('error' in result) {
			mcpError = result.error;
			return;
		}
		mcpName = '';
		mcpUrl = '';
		mcpToken = '';
		void mcpRegistry.connect(result.id);
	}

	function mcpBadge(id: string): { label: string; tone: 'neutral' | 'warning' | 'success' } {
		const state = mcpRegistry.states[id];
		if (!state || state.state === 'idle') return { label: 'not connected', tone: 'neutral' };
		if (state.state === 'connecting') return { label: 'connecting', tone: 'warning' };
		if (state.state === 'error') return { label: 'failed', tone: 'warning' };
		return { label: `${state.toolCount} tools`, tone: 'success' };
	}

	// Load the stored key whenever the selected provider changes.
	$effect(() => {
		const id = aiSettings.providerId;
		keyDraft = providerKeys.get(id) ?? '';
		revealKey = false;
		testState = 'idle';
		testMessage = '';
	});

	function saveKey() {
		const id = aiSettings.providerId;
		providerKeys.set(id, keyDraft, rememberKey);
		testState = 'idle';
		toasts.success(rememberKey ? 'Key saved on this device' : 'Key kept for this tab only');
	}

	function clearKey() {
		providerKeys.clear(aiSettings.providerId);
		keyDraft = '';
		testState = 'idle';
		testMessage = '';
	}

	async function testConnection() {
		if (testState === 'testing') return;
		const id = aiSettings.providerId;
		// Test what is in the field, not a stale stored key.
		if (keyDraft.trim() && keyDraft !== providerKeys.get(id)) {
			providerKeys.set(id, keyDraft, rememberKey);
		}
		testState = 'testing';
		testMessage = '';
		try {
			const models = await createAdapter().listModels();
			testState = 'ok';
			testMessage = models.length ? `Connected · ${models.length} models available` : 'Connected';
		} catch (error) {
			testState = 'error';
			testMessage = error instanceof Error ? error.message : 'Connection failed';
		}
	}

	function enable() {
		allowCloudAi(aiSettings.providerId, consent.scopes);
	}

	function setScope(scope: 'media' | 'audio', value: boolean) {
		if (scope === 'media') aiSettings.setShareMedia(value);
		else aiSettings.setShareAudio(value);
		if (aiConsent.state.mode === 'cloud-allowed') setConsentScope(scope, value);
	}
</script>

<div class="mb-6 flex flex-wrap items-start justify-between gap-3">
	<div class="min-w-0 flex-1">
		<h2 class="font-display text-[24px] font-extrabold">Studio AI</h2>
		<p class="mt-1 text-[13px] text-[var(--ui-text-muted)]">
			AI assistant for Meme Studio. Never publishes or spends credits without your request.
		</p>
	</div>
	<div class="flex shrink-0 flex-wrap items-center gap-2">
		<a
			href="/studio/create?panel=ai"
			class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-warm-600"
		>
			<Icon name="i-lucide-clapperboard" class="size-3.5" /> Open Studio AI
		</a>
		<a
			href={AI_CONSOLE_URL}
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
		>
			Bitdigo Console
			<Icon name="i-lucide-external-link" class="size-3" />
		</a>
	</div>
</div>

{#if !AI_ENABLED}
	<SectionCard class="border-warning/30 bg-warning/5 mb-5" bodyClass="p-4">
		<div class="flex items-start gap-3">
			<Icon name="i-lucide-power-off" class="text-warning mt-0.5 size-[18px]" />
			<div>
				<h3 class="text-[14px] font-bold">Disabled in this build</h3>
				<p class="mt-1 text-[12px] text-[var(--ui-text-muted)]">
					The deployment sets <code>PUBLIC_AI_ENABLED=false</code>, so the assistant is hidden.
					Local Auto Meme suggestions are unaffected.
				</p>
			</div>
		</div>
	</SectionCard>
{/if}

{#if provider.builtIn && me}
	<!-- Credits & gifts -->
	<SectionCard title="Credits & gifts" icon="i-lucide-wallet" class="mb-5">
		{#snippet actions()}
			<button
				type="button"
				onclick={() => void refreshCredits()}
				disabled={creditsBusy}
				class="inline-flex items-center gap-1 rounded-lg border border-[var(--ui-border)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-refresh-cw" class="size-3 {creditsBusy ? 'animate-spin' : ''}" />
				{creditsBusy ? 'Refreshing…' : 'Refresh'}
			</button>
		{/snippet}

		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3.5"
		>
			<div class="min-w-0">
				<p class="text-[11px] font-semibold tracking-wide text-[var(--ui-text-muted)] uppercase">
					Available balance
				</p>
				<p class="mt-0.5 text-[20px] font-extrabold text-[var(--ui-text)] tabular-nums">
					⚡ {formatCredits(aiSession.balanceUnits)}
					<span class="text-[12px] font-semibold text-[var(--ui-text-muted)]">credits</span>
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<a
					href={`${AI_CONSOLE_URL}/billing`}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-warm-600"
				>
					<Icon name="i-lucide-zap" class="size-3.5" />
					Top up credits
					<Icon name="i-lucide-external-link" class="size-3" />
				</a>
				<a
					href={`${AI_CONSOLE_URL}/keys`}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
				>
					<Icon name="i-lucide-key-round" class="size-3.5" />
					API keys
					<Icon name="i-lucide-external-link" class="size-3" />
				</a>
			</div>
		</div>

		{#if aiBilling.gifts.length}
			<div class="mt-3 flex flex-col gap-2">
				{#each aiBilling.gifts as gift (gift.id)}
					<div
						class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warm-500/40 bg-warm-500/10 px-3 py-2.5"
					>
						<div class="min-w-0 flex-1">
							<p class="text-[12.5px] font-bold text-[var(--ui-text)]">
								🎁 {gift.title}
							</p>
							{#if gift.message}
								<p class="mt-0.5 text-[11px] leading-snug text-[var(--ui-text-muted)]">
									{gift.message}
								</p>
							{/if}
							<p class="mt-1 text-[11px] font-bold text-[var(--brand-text)]">
								+{Number(gift.amountUnits).toLocaleString()} credits
								{#if gift.expiresAt}
									· expires {new Date(gift.expiresAt).toLocaleDateString()}
								{/if}
							</p>
						</div>
						<button
							type="button"
							onclick={() => void aiBilling.claimGift(gift.id)}
							disabled={aiBilling.claimingGiftId !== null}
							class="shrink-0 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
						>
							{aiBilling.claimingGiftId === gift.id ? 'Claiming…' : 'Claim'}
						</button>
					</div>
				{/each}
			</div>
		{:else if aiBilling.giftsLoading}
			<p class="mt-3 text-[11.5px] text-[var(--ui-text-muted)]">Checking for gifts…</p>
		{/if}

		{#if creditsError}
			<p class="mt-2 text-[11px] text-red-500">{creditsError}</p>
		{:else if aiBilling.giftError}
			<p class="mt-2 text-[11px] text-red-500">{aiBilling.giftError}</p>
		{/if}
	</SectionCard>
{/if}

<!-- Provider & access -->
<SectionCard title="Provider & access" icon="i-lucide-sparkles" class="mb-5">
	{#snippet actions()}
		{#if allowed}
			<Badge tone="success">Cloud AI on</Badge>
		{:else}
			<Badge tone="neutral">Local-only</Badge>
		{/if}
	{/snippet}

	<!-- Device permission bar -->
	<div
		class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
	>
		<div class="flex min-w-0 flex-1 items-center gap-2.5">
			<Icon
				name={allowed ? 'i-lucide-shield-check' : 'i-lucide-shield'}
				class="size-4 shrink-0 {allowed ? 'text-green-500' : 'text-[var(--ui-text-muted)]'}"
			/>
			<div class="min-w-0">
				<p class="text-[12.5px] font-bold text-[var(--ui-text)]">
					{allowed ? `${provider.label} allowed on this device` : 'Cloud AI is paused on this device'}
				</p>
				<p class="truncate text-[11px] text-[var(--ui-text-muted)]">
					{#if allowed}
						Granted {consent.grantedAt
							? new Date(consent.grantedAt).toLocaleDateString()
							: 'on this device'} · zero retention
					{:else}
						Per-device &amp; per-provider permission. Switching providers asks again.
					{/if}
				</p>
			</div>
		</div>
		{#if allowed}
			<button
				type="button"
				onclick={() => aiSession.revoke()}
				class="shrink-0 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-red-500"
			>
				Revoke
			</button>
		{:else}
			<button
				type="button"
				onclick={enable}
				disabled={!AI_ENABLED}
				class="shrink-0 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
			>
				Allow
			</button>
		{/if}
	</div>

	{#if !me && provider.builtIn}
		<p class="mb-3 flex items-center gap-1.5 text-[11.5px] text-[var(--ui-text-muted)]">
			<Icon name="i-lucide-info" class="size-3.5 shrink-0" />
			Sign in with your Nostr account to use Bitdigo AI credits.
		</p>
	{/if}

	<!-- Provider selector grid -->
	<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
		{#each AI_PROVIDERS as option (option.id)}
			<button
				type="button"
				disabled={!option.available || !AI_ENABLED}
				onclick={() => aiSettings.setProvider(option.id)}
				aria-pressed={aiSettings.providerId === option.id}
				class="rounded-xl border p-3 text-left transition disabled:opacity-55 {aiSettings.providerId ===
				option.id
					? 'border-warm-500 bg-warm-500/10'
					: 'border-[var(--ui-border)] hover:bg-[var(--interactive-hover-bg)]'}"
			>
				<div class="flex items-center gap-2">
					<Icon name={option.icon} class="size-4 text-warm-500" />
					<p class="text-[13px] font-bold text-[var(--ui-text)]">{option.label}</p>
					{#if option.available}
						{#if aiSettings.providerId === option.id}
							<Badge tone="primary" class="ml-auto">active</Badge>
						{/if}
					{:else}
						<Badge tone="neutral" class="ml-auto">next</Badge>
					{/if}
				</div>
				<p class="mt-1 text-[11px] text-[var(--ui-text-muted)]">{option.description}</p>
			</button>
		{/each}
	</div>

	<!-- Contextual connection details -->
	<div class="mt-4 border-t border-[var(--ui-border-muted)] pt-4">
		{#if provider.builtIn}
			<div class="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
				<span class="font-mono text-[var(--ui-text-muted)]">{AI_SERVICE_URL}</span>
				<div class="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-semibold">
					<a
						href={`${AI_CONSOLE_URL}/playground`}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-1 text-[var(--ui-link)] hover:underline"
					>
						Playground <Icon name="i-lucide-external-link" class="size-3" />
					</a>
					<a
						href={`${AI_CONSOLE_URL}/billing`}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-1 text-[var(--ui-link)] hover:underline"
					>
						Billing &amp; plans <Icon name="i-lucide-external-link" class="size-3" />
					</a>
					<a
						href={`${AI_CONSOLE_URL}/keys`}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-1 text-[var(--ui-link)] hover:underline"
					>
						API keys <Icon name="i-lucide-external-link" class="size-3" />
					</a>
				</div>
			</div>
		{:else}
			<div class="flex flex-col gap-3">
				{#if provider.id === 'custom'}
					<label class="flex flex-col gap-1.5">
						<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Base URL</span>
						<input
							type="url"
							value={aiSettings.customBaseUrl}
							oninput={(event) => aiSettings.setCustomBaseUrl(event.currentTarget.value)}
							placeholder="https://your-host/v1"
							class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
						/>
						<span class="text-[10.5px] text-[var(--ui-text-muted)]">
							Must speak the OpenAI /chat/completions protocol. Include the version segment (usually
							/v1).
						</span>
					</label>
				{/if}

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label class="flex flex-col gap-1.5">
						<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Model</span>
						<input
							type="text"
							value={aiSettings.modelFor(provider.id)}
							oninput={(event) => aiSettings.setByoModel(provider.id, event.currentTarget.value)}
							placeholder={provider.id === 'custom' ? 'model id' : 'default model'}
							class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
						/>
					</label>

					<label class="flex flex-col gap-1.5">
						<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">API key</span>
						<div class="flex gap-1.5">
							<input
								type={revealKey ? 'text' : 'password'}
								bind:value={keyDraft}
								placeholder={provider.id === 'openrouter' ? 'sk-or-…' : 'sk-…'}
								autocomplete="off"
								spellcheck="false"
								class="min-w-0 flex-1 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 font-mono text-[12px] text-[var(--ui-text)]"
							/>
							<button
								type="button"
								onclick={() => (revealKey = !revealKey)}
								aria-pressed={revealKey}
								aria-label={revealKey ? 'Hide key' : 'Show key'}
								class="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--ui-border)] text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
							>
								<Icon name={revealKey ? 'i-lucide-eye-off' : 'i-lucide-eye'} class="size-4" />
							</button>
						</div>
						{#if providerKeys.has(provider.id)}
							<span class="text-[10.5px] text-[var(--ui-text-muted)]">
								Stored: {providerKeys.hint(provider.id)}
							</span>
						{/if}
					</label>
				</div>

				<label class="flex items-start gap-2.5">
					<input
						type="checkbox"
						checked={rememberKey}
						onchange={(event) => (rememberKey = event.currentTarget.checked)}
						class="mt-0.5 size-4 accent-[var(--warm-500,#f59e0b)]"
					/>
					<span class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
						Remember on this device. Unchecked keeps the key only for this tab.
					</span>
				</label>

				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={saveKey}
						disabled={!keyDraft.trim()}
						class="rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
					>
						Save key
					</button>
					<button
						type="button"
						onclick={() => void testConnection()}
						disabled={!keyDraft.trim() || testState === 'testing'}
						class="rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)] disabled:opacity-40"
					>
						{testState === 'testing' ? 'Testing…' : 'Test connection'}
					</button>
					{#if providerKeys.has(provider.id)}
						<button
							type="button"
							onclick={clearKey}
							class="px-2 py-1.5 text-[11.5px] font-semibold text-[var(--ui-text-muted)] transition hover:text-red-500"
						>
							Remove key
						</button>
					{/if}
				</div>

				{#if testMessage}
					<p class="text-[11px] {testState === 'ok' ? 'text-green-600' : 'text-red-500'}">
						{testMessage}
					</p>
				{/if}

				<p class="text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
					Requests go straight from this browser to {provider.label} and are billed by that vendor.
					Keys stay on this device and are never included in encrypted backups.
				</p>
			</div>
		{/if}
	</div>
</SectionCard>

<!-- Model & quality -->
<SectionCard title="Model & quality" icon="i-lucide-sliders-horizontal" class="mb-5">
	{#if provider.builtIn}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<label class="flex flex-col gap-1.5">
				<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Model</span>
				<select
					value={aiSettings.model}
					onchange={(event) => aiSettings.setModel(event.currentTarget.value)}
					class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
				>
					{#each AI_MODEL_FALLBACK as model (model.key)}
						<option value={model.key}>{model.label}</option>
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1.5">
				<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Quality</span>
				<select
					value={aiSettings.tier}
					onchange={(event) => aiSettings.setTier(event.currentTarget.value as AiTier)}
					class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
				>
					{#each AI_TIER_OPTIONS as tier (tier.id)}
						<option value={tier.id}>{tier.label} — {tier.hint}</option>
					{/each}
				</select>
			</label>
		</div>
	{:else}
		<p class="text-[12px] text-[var(--ui-text-muted)]">
			{provider.label} uses the model configured under Provider &amp; access.
		</p>
	{/if}
	<label
		class="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
	>
		<input
			type="checkbox"
			checked={aiSettings.autoApply}
			onchange={(event) => aiSettings.setAutoApply(event.currentTarget.checked)}
			class="mt-0.5 size-4 accent-[var(--warm-500,#f59e0b)]"
		/>
		<span class="min-w-0">
			<span class="block text-[12.5px] font-bold text-[var(--ui-text)]">
				Apply new-caption suggestions without asking
			</span>
			<span class="mt-0.5 block text-[11px] leading-snug text-[var(--ui-text-muted)]">
				Only additive caption batches are auto-applied. Restyles, removals, trims and looks always
				ask. Every AI edit is still one ⌘Z step.
			</span>
		</span>
	</label>
</SectionCard>

<!-- Privacy & data -->
<SectionCard title="Privacy & data" icon="i-lucide-shield" class="mb-5">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Project structure and draft post text are shared when you send a request. Preview frames and
		audio stay off until enabled below.
	</p>
	<div class="flex flex-col gap-2">
		<label
			class="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
		>
			<input
				type="checkbox"
				checked={aiSettings.shareMedia}
				onchange={(event) => setScope('media', event.currentTarget.checked)}
				class="mt-0.5 size-4 accent-[var(--warm-500,#f59e0b)]"
			/>
			<span class="min-w-0">
				<span class="block text-[12.5px] font-bold text-[var(--ui-text)]">
					Share a preview frame
				</span>
				<span class="mt-0.5 block text-[11px] leading-snug text-[var(--ui-text-muted)]">
					One 512px JPEG of the current frame per message so the AI can see what is on screen. No
					video file, no audio.
				</span>
			</span>
		</label>
		<label
			class="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
		>
			<input
				type="checkbox"
				checked={aiSettings.shareAudio}
				onchange={(event) => setScope('audio', event.currentTarget.checked)}
				class="mt-0.5 size-4 accent-[var(--warm-500,#f59e0b)]"
			/>
			<span class="min-w-0">
				<span class="block text-[12.5px] font-bold text-[var(--ui-text)]">Allow audio clips</span>
				<span class="mt-0.5 block text-[11px] leading-snug text-[var(--ui-text-muted)]">
					Up to 15 seconds of mono audio, only when you ask the assistant to transcribe.
				</span>
			</span>
		</label>
	</div>

	<div
		class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ui-border-muted)] pt-3"
	>
		<p class="text-[11px] text-[var(--ui-text-muted)]">
			Chats stay in memory for this tab only.
		</p>
		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={() => aiSession.clear()}
				class="rounded-lg border border-[var(--ui-border)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
			>
				Clear conversation
			</button>
			<button
				type="button"
				onclick={() => aiSettings.reset()}
				class="rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--ui-text-muted)] transition hover:text-red-500"
			>
				Reset preferences
			</button>
		</div>
	</div>
</SectionCard>

<!-- External MCP tools -->
<SectionCard title="External tools (MCP)" icon="i-lucide-blocks">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Connect a remote Model Context Protocol server for extra tools. Read-only tools run directly;
		write actions always ask first.
	</p>

	{#if mcpRegistry.servers.length}
		<div class="mb-3 flex flex-col gap-2">
			{#each mcpRegistry.servers as server (server.id)}
				{@const badge = mcpBadge(server.id)}
				{@const state = mcpRegistry.states[server.id]}
				<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
					<div class="flex items-center gap-2">
						<div class="min-w-0 flex-1">
							<p class="truncate text-[12.5px] font-bold text-[var(--ui-text)]">{server.name}</p>
							<p class="truncate text-[10.5px] text-[var(--ui-text-muted)]">{server.url}</p>
						</div>
						<Badge tone={badge.tone}>{badge.label}</Badge>
					</div>
					{#if state?.error}
						<p class="mt-1 text-[10.5px] text-red-500">{state.error}</p>
					{/if}
					<div class="mt-2 flex items-center gap-1.5">
						<button
							type="button"
							onclick={() => void mcpRegistry.connect(server.id)}
							disabled={state?.state === 'connecting'}
							class="rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-accented)] disabled:opacity-40"
						>
							{state?.state === 'connecting' ? 'Connecting…' : 'Connect'}
						</button>
						<button
							type="button"
							onclick={() => mcpRegistry.removeServer(server.id)}
							class="px-2 py-1.5 text-[11px] font-semibold text-[var(--ui-text-muted)] transition hover:text-red-500"
						>
							Remove
						</button>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<details class="group rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)]">
		<summary
			class="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[12px] font-bold text-[var(--ui-text)] select-none"
		>
			<span class="inline-flex items-center gap-1.5">
				<Icon name="i-lucide-plus" class="size-3.5 text-[var(--ui-text-muted)]" />
				Add MCP server
			</span>
			<Icon
				name="i-lucide-chevron-down"
				class="size-3.5 text-[var(--ui-text-muted)] transition group-open:rotate-180"
			/>
		</summary>
		<div class="border-t border-[var(--ui-border-muted)] p-3">
			<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
				<label class="flex flex-col gap-1.5">
					<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Name</span>
					<input
						type="text"
						bind:value={mcpName}
						placeholder="Image lab"
						class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
					/>
				</label>
				<label class="flex flex-col gap-1.5">
					<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Endpoint URL</span>
					<input
						type="url"
						bind:value={mcpUrl}
						placeholder="https://mcp.example.com/mcp"
						class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
					/>
				</label>
				<label class="flex flex-col gap-1.5 sm:col-span-2">
					<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">
						Bearer token (optional)
					</span>
					<input
						type="password"
						bind:value={mcpToken}
						autocomplete="off"
						spellcheck="false"
						placeholder="token"
						class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg)] px-2.5 py-2 font-mono text-[12px] text-[var(--ui-text)]"
					/>
				</label>
			</div>

			{#if mcpError}
				<p class="mt-2 text-[11px] text-red-500">{mcpError}</p>
			{/if}

			<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
				<button
					type="button"
					onclick={addMcpServer}
					disabled={!mcpUrl.trim()}
					class="rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
				>
					Add &amp; connect
				</button>
				<span class="text-[10.5px] text-[var(--ui-text-muted)]">
					Tokens stay on this device and are never synced.
				</span>
			</div>
		</div>
	</details>
</SectionCard>
