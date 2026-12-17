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

	function formatCredits(value: string | null | undefined): string {
		const amount = Number(value ?? 0);
		return Number.isFinite(amount) ? amount.toLocaleString() : (value ?? '—');
	}

	async function refreshCredits() {
		if (creditsBusy || !provider.builtIn || !me) return;
		creditsBusy = true;
		try {
			const balance = await createAdapter().balance?.();
			if (balance) aiSession.balanceUnits = balance.balanceUnits;
		} catch {
			/* Balance is a hint; gifts can still load below. */
		} finally {
			creditsBusy = false;
		}
		await aiBilling.loadGifts();
	}

	// Load the balance and gift list when the built-in provider is active.
	$effect(() => {
		if (!provider.builtIn || !me) return;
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

<h2 class="mb-1 font-display text-[24px] font-extrabold">Studio AI</h2>
<p class="mb-4 text-[13px] text-[var(--ui-text-muted)]">
	The assistant in the Meme Studio reads your project and suggests edits. It never publishes, never
	spends credits without a request, and works only after you allow cloud AI on this device.
</p>

<div class="mb-6 flex flex-wrap items-center gap-2">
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
		<Icon name="i-lucide-layout-dashboard" class="size-3.5" /> Bitdigo Console
		<Icon name="i-lucide-external-link" class="size-3" />
	</a>
	<a
		href={`${AI_CONSOLE_URL}/keys`}
		target="_blank"
		rel="noopener noreferrer"
		class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
	>
		<Icon name="i-lucide-key-round" class="size-3.5" /> API keys
		<Icon name="i-lucide-external-link" class="size-3" />
	</a>
	<a
		href={`${AI_CONSOLE_URL}/billing`}
		target="_blank"
		rel="noopener noreferrer"
		class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
	>
		<Icon name="i-lucide-zap" class="size-3.5" /> Billing &amp; credits
		<Icon name="i-lucide-external-link" class="size-3" />
	</a>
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

<!-- Consent -->
<SectionCard title="Cloud AI permission" icon="i-lucide-shield-check" class="mb-5">
	{#snippet actions()}
		{#if allowed}
			<Badge tone="success">allowed</Badge>
		{:else}
			<Badge tone="neutral">local-only</Badge>
		{/if}
	{/snippet}
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Permission is per device and per provider. Switching provider asks again. Revoking stops any
		request in flight and clears the conversation.
	</p>
	<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
		<div class="flex items-center gap-2">
			<Icon name={provider.icon} class="size-4 text-warm-500" />
			<div class="min-w-0 flex-1">
				<p class="text-[13px] font-bold text-[var(--ui-text)]">{provider.label}</p>
				<p class="text-[11px] text-[var(--ui-text-muted)]">
					{provider.builtIn ? AI_SERVICE_URL : 'Not connected yet'}
				</p>
			</div>
			{#if allowed}
				<button
					type="button"
					onclick={() => aiSession.revoke()}
					class="rounded-lg border border-[var(--ui-border)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
				>
					Revoke
				</button>
			{:else}
				<button
					type="button"
					onclick={enable}
					disabled={!AI_ENABLED}
					class="rounded-lg bg-[var(--brand-fill)] px-2.5 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
				>
					Allow
				</button>
			{/if}
		</div>
		{#if allowed}
			<p class="mt-2 text-[11px] text-[var(--ui-text-muted)]">
				Granted {consent.grantedAt
					? new Date(consent.grantedAt).toLocaleDateString()
					: 'on this device'}. Prompts run with zero retention; media and audio sharing stay off
				until you enable them.
			</p>
		{/if}
	</div>
	{#if !me}
		<p class="mt-3 flex items-center gap-1.5 text-[11.5px] text-[var(--ui-text-muted)]">
			<Icon name="i-lucide-info" class="size-3.5" />
			Built-in AI needs a sign-in because credits are per Nostr account.
		</p>
	{/if}
</SectionCard>

<!-- Provider -->
<SectionCard title="Provider" icon="i-lucide-sparkles" class="mb-5">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Built-in AI is prepaid through the Bitdigo AI service. Bring-your-own providers use your own key
		and are billed by that vendor.
	</p>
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
	<p class="mt-2 text-[11px] text-[var(--ui-text-muted)]">
		Provider keys are stored on this device only and are never included in the encrypted settings
		backup.
	</p>
</SectionCard>

<!-- Provider connection -->
<SectionCard title="Provider connection" icon="i-lucide-plug" class="mb-5">
	{#if provider.builtIn}
		<p class="text-[12px] text-[var(--ui-text-muted)]">
			Built-in AI signs in with your Nostr key, and usage is metered against prepaid credits. Top up
			from the credits chip in the studio panel.
		</p>
		<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] font-semibold">
			<a
				href={AI_CONSOLE_URL}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex items-center gap-1 text-[var(--ui-link)] hover:underline"
			>
				Bitdigo Console <Icon name="i-lucide-external-link" class="size-3" />
			</a>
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
						class="grid size-9 place-items-center rounded-lg border border-[var(--ui-border)] text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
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
				Requests go straight from this browser to {provider.label}; they are billed by that vendor,
				not with Bitdigo credits. Keys never enter the NIP-78 settings backup or any Nostr event.
			</p>
		</div>
	{/if}
</SectionCard>

{#if provider.builtIn && me}
	<!-- Credits & gifts -->
	<SectionCard title="Credits & gifts" icon="i-lucide-wallet" class="mb-5">
		{#snippet actions()}
			<div class="flex items-center gap-2">
				<span class="text-[12px] font-bold text-[var(--ui-text)] tabular-nums">
					⚡ {formatCredits(aiSession.balanceUnits)} credits
				</span>
				<a
					href={`${AI_CONSOLE_URL}/billing`}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-fill)] px-2.5 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-warm-600"
				>
					Top up
					<Icon name="i-lucide-external-link" class="size-3" />
				</a>
				<button
					type="button"
					onclick={() => void refreshCredits()}
					disabled={creditsBusy}
					class="rounded-lg border border-[var(--ui-border)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)] disabled:opacity-40"
				>
					{creditsBusy ? 'Refreshing…' : 'Refresh'}
				</button>
			</div>
		{/snippet}

		<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
			Gifts are issued by the Bitdigo team and claim once into your personal credit balance. Top up
			from the credits chip in the Meme Studio panel.
		</p>

		{#if aiBilling.gifts.length}
			<div class="flex flex-col gap-2">
				{#each aiBilling.gifts as gift (gift.id)}
					<div
						class="flex items-start gap-3 rounded-xl border border-warm-500/40 bg-warm-500/10 px-3 py-2"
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
			<p class="text-[11.5px] text-[var(--ui-text-muted)]">Checking for gifts…</p>
		{:else}
			<p class="text-[11.5px] text-[var(--ui-text-muted)]">No gifts available right now.</p>
		{/if}

		{#if aiBilling.giftError}
			<p class="mt-2 text-[11px] text-red-500">{aiBilling.giftError}</p>
		{/if}
	</SectionCard>
{/if}

<!-- External MCP tools -->
<SectionCard title="External tools (MCP)" icon="i-lucide-plug" class="mb-5">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Connect a remote Model Context Protocol server to give the assistant extra tools (image
		generation, your own automations). The server must allow browser requests (CORS). Read-only
		tools run directly; every other call asks first and shows its arguments.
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

	<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
		<label class="flex flex-col gap-1.5">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Name</span>
			<input
				type="text"
				bind:value={mcpName}
				placeholder="Image lab"
				class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
			/>
		</label>
		<label class="flex flex-col gap-1.5">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Endpoint URL</span>
			<input
				type="url"
				bind:value={mcpUrl}
				placeholder="https://mcp.example.com/mcp"
				class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
			/>
		</label>
		<label class="flex flex-col gap-1.5 sm:col-span-2">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]"
				>Bearer token (optional)</span
			>
			<input
				type="password"
				bind:value={mcpToken}
				autocomplete="off"
				spellcheck="false"
				placeholder="token"
				class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 font-mono text-[12px] text-[var(--ui-text)]"
			/>
		</label>
	</div>

	{#if mcpError}
		<p class="mt-2 text-[11px] text-red-500">{mcpError}</p>
	{/if}

	<button
		type="button"
		onclick={addMcpServer}
		disabled={!mcpUrl.trim()}
		class="mt-2 rounded-lg bg-[var(--accent-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:opacity-90 disabled:opacity-40"
	>
		Add & connect
	</button>
	<p class="mt-2 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
		Tokens stay on this device and are never synced. Tool lists are fetched when you connect or send
		a message; no project data is sent until a tool runs.
	</p>
</SectionCard>

<!-- Model -->
<SectionCard title="Model & quality" icon="i-lucide-sliders-horizontal" class="mb-5">
	{#if provider.builtIn}
		<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
			Fast is the cheapest and is enough for captions and copy. Reasoning costs more and is better
			for multi-step edits.
		</p>
		<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
			{provider.label} uses the model configured under Provider connection. Routing tiers are a built-in-only
			feature.
		</p>
	{/if}
	<label
		class="mt-3 flex items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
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

<!-- What can be shared -->
<SectionCard title="What can be shared" icon="i-lucide-shield" class="mb-5">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Project structure (captions, timings, styles) and your draft post caption + hashtags are always
		part of a request — that draft text becomes public when you post it. Pixel and audio data stay
		off until you allow them here.
	</p>
	<div class="flex flex-col gap-2">
		<label
			class="flex items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
		>
			<input
				type="checkbox"
				checked={aiSettings.shareMedia}
				onchange={(event) => setScope('media', event.currentTarget.checked)}
				class="mt-0.5 size-4 accent-[var(--warm-500,#f59e0b)]"
			/>
			<span class="min-w-0">
				<span class="block text-[12.5px] font-bold text-[var(--ui-text)]"
					>Share a preview frame</span
				>
				<span class="mt-0.5 block text-[11px] leading-snug text-[var(--ui-text-muted)]">
					One 512px JPEG of the current frame per message, so the AI can talk about what is on
					screen. No video file, no audio.
				</span>
			</span>
		</label>
		<label
			class="flex items-start gap-2.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3"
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
					Up to 15 seconds of mono audio, only when you ask the assistant to transcribe. This is
					what auto-captions are built from.
				</span>
			</span>
		</label>
	</div>
	<p class="mt-2 text-[11px] text-[var(--ui-text-muted)]">
		These scopes are part of the consent grant — changing them takes effect immediately.
	</p>
</SectionCard>

<!-- Conversation data -->
<SectionCard title="Conversation" icon="i-lucide-message-square" class="mb-5">
	<p class="mb-3 text-[12px] text-[var(--ui-text-muted)]">
		Chats live in memory for this tab only. Clearing drops the transcript and the local history used
		for follow-up questions.
	</p>
	<div class="flex flex-wrap items-center gap-2">
		<button
			type="button"
			onclick={() => aiSession.clear()}
			class="rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
		>
			Clear conversation
		</button>
		<button
			type="button"
			onclick={() => aiSettings.reset()}
			class="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text-muted)]"
		>
			Reset preferences
		</button>
	</div>
</SectionCard>

<SectionCard class="border-primary-500/20 bg-primary-500/5" bodyClass="p-4">
	<div class="flex items-start gap-3">
		<Icon name="i-lucide-clipboard-check" class="mt-0.5 size-[18px] text-[var(--ui-link)]" />
		<div>
			<h3 class="text-[14px] font-bold">What ships next</h3>
			<p class="mt-1 text-[12px] text-[var(--ui-text-muted)]">
				The mobile studio sheet. Provider keys, MCP tools, scoped frame/audio sharing, transcription
				and project edits already work here and in the editor panel.
			</p>
		</div>
	</div>
</SectionCard>
