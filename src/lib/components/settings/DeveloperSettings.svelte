<script lang="ts">
	import { onMount } from 'svelte';
	import SectionCard from '$lib/components/settings/SectionCard.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { confirms } from '$lib/stores/confirms.svelte';
	import { timeAgo, timeFull } from '$lib/utils/format';
	import {
		createApiKey,
		getApiKeys,
		openAiBaseUrl,
		revokeApiKey,
		type ApiKeyApp,
		type ApiKeyRecord
	} from '$lib/ai/api-keys';

	let loading = $state(true);
	let error = $state<string | null>(null);
	let keys = $state<ApiKeyRecord[]>([]);
	let apps = $state<ApiKeyApp[]>([]);

	let createOpen = $state(false);
	let name = $state('');
	let appId = $state('cli');
	let expiry = $state('90');
	let creating = $state(false);

	let revealOpen = $state(false);
	let createdKey = $state('');
	let createdName = $state('');
	let createdApp = $state('');

	const baseUrl = openAiBaseUrl();

	function errorMessage(cause: unknown): string {
		return cause instanceof Error ? cause.message : 'Could not load API keys';
	}

	async function load() {
		loading = true;
		error = null;
		try {
			const result = await getApiKeys();
			keys = result.keys;
			apps = result.availableApps;
			if (!apps.some((app) => app.id === appId)) {
				appId = apps[0]?.id ?? 'cli';
			}
		} catch (cause) {
			error = errorMessage(cause);
		} finally {
			loading = false;
		}
	}

	onMount(load);

	async function copy(text: string, label: string) {
		try {
			await navigator.clipboard.writeText(text);
			toasts.success(`${label} copied`);
		} catch {
			toasts.error('Could not copy to the clipboard');
		}
	}

	function openCreate() {
		name = '';
		appId = apps[0]?.id ?? 'cli';
		expiry = '90';
		createOpen = true;
	}

	async function create() {
		const trimmed = name.trim();
		if (!trimmed) {
			toasts.error('Give the key a name');
			return;
		}
		creating = true;
		try {
			const result = await createApiKey({
				name: trimmed,
				appId,
				...(expiry === 'never' ? {} : { expiresInDays: Number(expiry) })
			});
			createdKey = result.apiKey;
			createdName = result.key.name;
			createdApp = result.key.appName;
			createOpen = false;
			revealOpen = true;
			await load();
		} catch (cause) {
			toasts.error(errorMessage(cause));
		} finally {
			creating = false;
		}
	}

	async function revoke(key: ApiKeyRecord) {
		const confirmed = await confirms.danger({
			title: 'Revoke API key?',
			message: `“${key.name}” will stop working immediately. Any CLI using it must be given a new key.`,
			confirmLabel: 'Revoke'
		});
		if (!confirmed) return;
		try {
			await revokeApiKey(key.id);
			toasts.success('API key revoked');
			await load();
		} catch (cause) {
			toasts.error(errorMessage(cause));
		}
	}

	function lastUsed(iso: string | null): string {
		if (!iso) return 'Never used';
		const seconds = Date.parse(iso) / 1000;
		return `Last used ${timeAgo(seconds)}`;
	}

	function created(iso: string): string {
		return timeFull(Date.parse(iso) / 1000);
	}

	function expiryLabel(iso: string | null): string {
		if (!iso) return 'No expiry';
		return `Expires ${new Date(iso).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		})}`;
	}
</script>

<h2 class="mb-1 font-display text-[24px] font-extrabold">Developer</h2>
<p class="mb-4 text-[13px] text-[var(--ui-text-muted)]">
	Personal API keys for ZCode, Pi, or any OpenAI-compatible CLI — billed to your Bitdigo AI credit
	balance.
</p>

<div class="mb-6 flex flex-wrap items-center gap-2">
	<a
		href="https://bitdigo.com/ai.html#docs"
		target="_blank"
		rel="noopener noreferrer"
		class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-warm-600"
	>
		<Icon name="i-lucide-book-open" class="size-3.5" /> Bitdigo AI docs
		<Icon name="i-lucide-external-link" class="size-3" />
	</a>
	<a
		href="https://bitdigo.com/ai.html#console"
		target="_blank"
		rel="noopener noreferrer"
		class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
	>
		<Icon name="i-lucide-key-round" class="size-3.5" /> API console
		<Icon name="i-lucide-external-link" class="size-3" />
	</a>
	<a
		href="/settings/ai"
		class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
	>
		<Icon name="i-lucide-sparkles" class="size-3.5" /> Studio AI settings
	</a>
</div>

<SectionCard
	title="Developer API keys"
	description="Create a personal key for ZCode, Pi, or any OpenAI-compatible CLI. Keys are shown once and billed to your account."
	icon="i-lucide-key-round"
	class="mb-5"
>
	<div class="mb-3 flex flex-wrap items-center justify-between gap-3">
		<p class="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--ui-text-muted)]">
			Base URL <code class="truncate font-mono text-[var(--ui-text)]">{baseUrl}</code>
			<button
				type="button"
				onclick={() => copy(baseUrl, 'Base URL')}
				aria-label="Copy base URL"
				title="Copy base URL"
				class="grid size-6 shrink-0 place-items-center rounded-md text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
			>
				<Icon name="i-lucide-copy" class="size-3.5" />
			</button>
		</p>
		<Button size="sm" color="primary" icon="i-lucide-plus" onclick={openCreate}>Create key</Button>
	</div>

	{#if loading}
		<p class="py-6 text-center text-[12.5px] text-[var(--ui-text-muted)]">Loading keys…</p>
	{:else if error}
		<div
			class="flex items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--tone-error-text)_35%,transparent)] bg-[color-mix(in_oklab,var(--tone-error-text)_8%,transparent)] px-3 py-2.5 text-[12.5px]"
		>
			<Icon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-[var(--tone-error-text)]" />
			<span class="min-w-0 flex-1">{error}</span>
			<Button size="sm" variant="ghost" onclick={load}>Retry</Button>
		</div>
	{:else if keys.length === 0}
		<div class="rounded-xl border border-dashed border-[var(--ui-border)] px-4 py-8 text-center">
			<Icon name="i-lucide-key-round" class="mx-auto size-6 text-[var(--ui-text-muted)]" />
			<p class="mt-2 text-[13px] font-semibold">No API keys yet</p>
			<p class="mt-0.5 text-[12px] text-[var(--ui-text-muted)]">
				Create one, then paste it into your CLI's OpenAI-compatible provider settings.
			</p>
		</div>
	{:else}
		<div class="divide-y divide-[var(--ui-border-muted)]">
			{#each keys as key (key.id)}
				<div class="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
					<span
						class="hex-clip mt-0.5 grid size-8 shrink-0 place-items-center bg-primary-500/10 text-[var(--ui-link)]"
					>
						<Icon name="i-lucide-key-round" class="size-4" />
					</span>
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
							<p class="truncate text-[13.5px] font-bold">{key.name}</p>
							<span
								class="rounded-full bg-[var(--ui-bg-muted)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
							>
								{key.appName}
							</span>
						</div>
						<p class="mt-0.5 font-mono text-[12px] text-[var(--ui-text-muted)]">
							{key.prefix}…
						</p>
						<p class="mt-0.5 text-[11.5px] text-[var(--ui-text-muted)]">
							Created {created(key.createdAt)} · {lastUsed(key.lastUsedAt)} · {expiryLabel(
								key.expiresAt
							)}
						</p>
					</div>
					<Button
						size="sm"
						color="error"
						variant="ghost"
						icon="i-lucide-trash-2"
						onclick={() => revoke(key)}
					>
						Revoke
					</Button>
				</div>
			{/each}
		</div>
	{/if}

	<p class="mt-3 text-[11.5px] text-[var(--ui-text-muted)]">
		Keys only work with AI endpoints ({baseUrl}/chat/completions and /models). They cannot manage
		apps, keys, or billing.
	</p>
</SectionCard>

<Dialog bind:open={createOpen} title="Create API key">
	<div class="space-y-3">
		<label class="flex flex-col gap-1.5">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Name</span>
			<Input
				bind:value={name}
				placeholder="zcode-laptop"
				maxlength={64}
				autocomplete="off"
				onkeydown={(event) => {
					if (event.key === 'Enter') create();
				}}
			/>
		</label>

		<label class="flex flex-col gap-1.5">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">App</span>
			<select
				bind:value={appId}
				class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
			>
				{#each apps as app (app.id)}
					<option value={app.id}>{app.name} ({app.id})</option>
				{/each}
			</select>
			<span class="text-[11px] text-[var(--ui-text-muted)]">
				The app controls the system prompt, rate limits, and allowed models. CLI is the neutral
				default.
			</span>
		</label>

		<label class="flex flex-col gap-1.5">
			<span class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">Expires</span>
			<select
				bind:value={expiry}
				class="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-2.5 py-2 text-[12.5px] text-[var(--ui-text)]"
			>
				<option value="30">30 days</option>
				<option value="90">90 days</option>
				<option value="365">1 year</option>
				<option value="never">Never</option>
			</select>
		</label>
	</div>

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (createOpen = false)}>Cancel</Button>
		<Button color="primary" disabled={creating} onclick={create}>
			{creating ? 'Creating…' : 'Create key'}
		</Button>
	{/snippet}
</Dialog>

<Dialog bind:open={revealOpen} title="Copy your API key">
	<div class="space-y-4">
		<div
			class="flex items-start gap-2.5 rounded-xl border border-[color-mix(in_oklab,var(--tone-warning-text)_35%,transparent)] bg-[color-mix(in_oklab,var(--tone-warning-text)_8%,transparent)] p-3"
		>
			<Icon
				name="i-lucide-triangle-alert"
				class="mt-0.5 size-4 shrink-0 text-[var(--tone-warning-text)]"
			/>
			<p class="text-[12px] leading-snug">
				This is the only time the full key is shown. Copy it now; if you lose it, revoke the key and
				create a new one.
			</p>
		</div>

		<div class="space-y-1.5">
			<p class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">
				{createdName} · {createdApp}
			</p>
			<div
				class="flex items-center gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-3 py-2"
			>
				<code class="min-w-0 flex-1 font-mono text-[12px] break-all">{createdKey}</code>
				<Button size="sm" icon="i-lucide-copy" onclick={() => copy(createdKey, 'API key')}>
					Copy
				</Button>
			</div>
		</div>

		<div class="space-y-1.5">
			<p class="text-[11.5px] font-bold text-[var(--ui-text-muted)]">OpenAI-compatible base URL</p>
			<div
				class="flex items-center gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-bg-muted)] px-3 py-2"
			>
				<code class="min-w-0 flex-1 font-mono text-[12px] break-all">{baseUrl}</code>
				<Button size="sm" icon="i-lucide-copy" onclick={() => copy(baseUrl, 'Base URL')}>
					Copy
				</Button>
			</div>
		</div>

		<p class="text-[11.5px] text-[var(--ui-text-muted)]">
			In ZCode, Pi, or any OpenAI-compatible tool, set the base URL above and use this key as the
			API key. Pick a model id from <code class="font-mono">{baseUrl}/models</code>.
		</p>

		<a
			href="https://bitdigo.com/ai.html#docs"
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex items-center gap-1 text-[11.5px] font-bold text-[var(--ui-link)] hover:underline"
		>
			Setup examples for CLI tools in the Bitdigo AI docs
			<Icon name="i-lucide-external-link" class="size-3" />
		</a>
	</div>

	{#snippet footer()}
		<Button color="primary" onclick={() => (revealOpen = false)}>Done</Button>
	{/snippet}
</Dialog>
