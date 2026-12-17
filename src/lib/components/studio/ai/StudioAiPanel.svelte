<script lang="ts">
	/**
	 * Studio AI panel (desktop rail, inline — no dialog chrome).
	 *
	 * Consent → streaming conversation → tool chips → approval cards. Nothing
	 * here can change the project without the creator tapping Apply.
	 */
	import { onMount } from 'svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import QrCode from '$lib/components/ui/QrCode.svelte';
	import { identity } from '$lib/nostr/identity.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { AI_CONSOLE_URL, AI_ENABLED, AI_MOCK, AI_SERVICE_URL } from '$lib/ai/config';
	import { aiApprovals } from '$lib/ai/approval.svelte';
	import { aiBilling, formatPackPrice } from '$lib/ai/billing.svelte';
	import { parseMarkdown, type InlineToken } from '$lib/ai/format/markdown';
	import { allowCloudAi, setConsentScope } from '$lib/ai/consent';
	import { aiConsent } from '$lib/ai/consent-state.svelte';
	import { aiSession } from '$lib/ai/session.svelte';
	import { aiSettings } from '$lib/ai/settings.svelte';
	import { createAdapter } from '$lib/ai/transport/registry';
	import type { MemeToolHost } from '$lib/ai/tools/host';

	let {
		context = () => '',
		host
	}: {
		/** Compact project summary built by the editor (already normalized). */
		context?: () => string;
		/** Editor implementation of the tool host; absent in preview-only hosts. */
		host?: MemeToolHost;
	} = $props();

	const QUICK_PROMPTS = [
		'What can you help me with here?',
		'Suggest 3 captions for this clip',
		'Write a short post caption'
	];

	let draft = $state('');
	let localNote = $state(false);
	let balanceBusy = $state(false);
	let transcriptEl = $state<HTMLDivElement | null>(null);
	let slipInput = $state<HTMLInputElement | null>(null);

	const allowed = $derived(aiConsent.covers(aiSettings.providerId));
	const provider = $derived(aiSettings.provider);
	const signedIn = $derived(identity.current !== null);
	const serviceHost = $derived.by(() => {
		try {
			return new URL(AI_SERVICE_URL).host;
		} catch {
			return 'ai.bitdigo.com';
		}
	});

	/** Where this provider actually sends data (shown in the consent card). */
	const providerHost = $derived.by(() => {
		if (provider.builtIn) return serviceHost;
		const base = aiSettings.baseUrlFor(provider.id);
		try {
			return base ? new URL(base).host : provider.label;
		} catch {
			return provider.label;
		}
	});

	onMount(() => {
		aiSession.ensureConsent();
		void refreshBalance();
		// Quietly discover claimable gifts so the credits chip can advertise them.
		if (provider.builtIn && (signedIn || AI_MOCK)) void aiBilling.loadGifts();
	});

	async function refreshBalance() {
		if (balanceBusy || !AI_ENABLED || !allowed || (!signedIn && !AI_MOCK) || !provider.builtIn)
			return;
		balanceBusy = true;
		try {
			const balance = await createAdapter().balance?.();
			if (balance) aiSession.balanceUnits = balance.balanceUnits;
		} catch {
			/* balance is a hint — a failure must not block chatting */
		} finally {
			balanceBusy = false;
		}
	}

	/**
	 * Grants cover the provider plus the data scopes chosen below. Toggling a
	 * scope after granting updates the existing grant immediately.
	 */
	function enable() {
		allowCloudAi(aiSettings.providerId, {
			media: aiSettings.shareMedia,
			audio: aiSettings.shareAudio
		});
		void refreshBalance();
	}

	function setScope(scope: 'media' | 'audio', value: boolean) {
		if (scope === 'media') aiSettings.setShareMedia(value);
		else aiSettings.setShareAudio(value);
		if (aiConsent.state.mode === 'cloud-allowed') setConsentScope(scope, value);
	}

	async function submit(text = draft) {
		const message = text.trim();
		if (!message || aiSession.sending) return;
		draft = '';
		localNote = false;
		stickToBottom = true;
		await aiSession.send(message, context(), host);
		void refreshBalance();
	}

	/** Ghost preview is only meaningful for caption additions/replacement. */
	const canPreview = $derived(
		aiApprovals.pending?.batch.changes.some(
			(change) => change.op === 'add-captions' || change.op === 'set-captions'
		) ?? false
	);

	function retry() {
		const lastUser = [...aiSession.items].reverse().find((item) => item.role === 'user');
		if (lastUser) void submit(lastUser.text);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.shiftKey) return;
		event.preventDefault();
		void submit();
	}

	function formatUnits(value: string | null): string {
		if (!value) return '—';
		try {
			return Number(BigInt(value)).toLocaleString();
		} catch {
			return value;
		}
	}

	async function copyInvoice() {
		const value = aiBilling.invoice;
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			toasts.success('Invoice copied');
		} catch {
			toasts.error('Could not copy the invoice');
		}
	}

	function onSlipPick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) void aiBilling.submitSlip(file);
		input.value = '';
	}

	// Follow the stream only while the reader is already at the bottom, so
	// scrolling back through a long answer is not yanked away.
	let stickToBottom = $state(true);

	function onTranscriptScroll() {
		const el = transcriptEl;
		if (!el) return;
		stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
	}

	$effect(() => {
		const last = aiSession.items[aiSession.items.length - 1];
		if (last) void last.text;
		void aiSession.items.length;
		if (!transcriptEl || !stickToBottom) return;
		transcriptEl.scrollTop = transcriptEl.scrollHeight;
	});
</script>

<!-- The panel owns a bounded column so the composer can stay pinned to the
     bottom while the transcript scrolls (desktop rail and mobile sheet). -->
<div class="flex min-h-0 flex-1 flex-col">
	{#snippet aiInline(tokens: InlineToken[])}
		{#each tokens as token, tokenIndex (tokenIndex)}
			{#if token.kind === 'bold'}<strong>{token.text}</strong>
			{:else if token.kind === 'italic'}<em>{token.text}</em>
			{:else if token.kind === 'code'}<code>{token.text}</code>
			{:else}{token.text}{/if}
		{/each}
	{/snippet}
	{#if !AI_ENABLED}
		<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
			<p class="text-[12px] font-bold text-[var(--ui-text)]">Assistant is turned off</p>
			<p class="mt-1 text-[11px] leading-snug text-[var(--ui-text-muted)]">
				This build does not include cloud AI. Local Auto Meme suggestions still work from the
				inspector.
			</p>
		</div>
	{:else if !allowed}
		<!-- Consent gate: nothing is sent before this is granted. -->
		<div class="flex flex-col gap-3">
			<div class="rounded-xl border border-warm-500/30 bg-warm-500/5 p-3">
				<div class="flex items-center gap-2">
					<span class="grid size-7 place-items-center rounded-lg bg-warm-500/15 text-warm-500">
						<Icon name="i-lucide-sparkles" class="size-4" />
					</span>
					<div class="min-w-0">
						<p class="text-[12.5px] font-bold text-[var(--ui-text)]">AI suggests, you approve</p>
						<p class="truncate text-[10.5px] text-[var(--ui-text-muted)]">
							{provider.label} · {providerHost}
						</p>
					</div>
				</div>

				<ul class="mt-3 flex flex-col gap-1.5 text-[11px] leading-snug text-[var(--ui-text-muted)]">
					<li class="flex gap-1.5">
						<Icon name="i-lucide-upload" class="mt-0.5 size-3 shrink-0 text-warm-500" />
						<span
							>Sends your prompt, a short project summary, and the draft post caption + hashtags
							(that text becomes public when you post).</span
						>
					</li>
					<li class="flex gap-1.5">
						<Icon name="i-lucide-eye-off" class="mt-0.5 size-3 shrink-0 text-warm-500" />
						<span>
							{provider.builtIn
								? 'Zero retention — the service does not store prompts or answers.'
								: `Retention follows ${provider.label}'s own policy.`}
						</span>
					</li>
					<li class="flex gap-1.5">
						<Icon name="i-lucide-shield-x" class="mt-0.5 size-3 shrink-0 text-warm-500" />
						<span>Never sends your keys or other drafts.</span>
					</li>
				</ul>

				<!-- Optional data scopes: off unless the creator ticks them. -->
				<div class="mt-2.5 flex flex-col gap-1.5">
					<label class="flex items-start gap-2 rounded-lg bg-[var(--ui-bg)] px-2 py-1.5">
						<input
							type="checkbox"
							checked={aiSettings.shareMedia}
							onchange={(event) => setScope('media', event.currentTarget.checked)}
							class="mt-0.5 size-3.5 accent-[var(--warm-500,#f59e0b)]"
						/>
						<span class="text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
							Attach a small frame (512px JPEG) so the AI can see the meme
						</span>
					</label>
					<label class="flex items-start gap-2 rounded-lg bg-[var(--ui-bg)] px-2 py-1.5">
						<input
							type="checkbox"
							checked={aiSettings.shareAudio}
							onchange={(event) => setScope('audio', event.currentTarget.checked)}
							class="mt-0.5 size-3.5 accent-[var(--warm-500,#f59e0b)]"
						/>
						<span class="text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
							Allow a ≤15s audio clip for transcription (auto-captions)
						</span>
					</label>
				</div>

				<button
					type="button"
					onclick={enable}
					class="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-fill)] px-3 py-2 text-[12px] font-bold text-white transition hover:bg-warm-600 active:scale-[0.99]"
				>
					<Icon name="i-lucide-sparkles" class="size-3.5" />
					Enable AI
				</button>
				<button
					type="button"
					onclick={() => (localNote = true)}
					class="mt-1.5 w-full rounded-lg px-3 py-1.5 text-[11px] font-semibold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
				>
					Keep it local-only
				</button>
				{#if localNote}
					<p class="mt-1 text-center text-[10.5px] text-[var(--ui-text-dimmed)]">
						Staying local — Auto Meme suggestions still work in the inspector.
					</p>
				{/if}
			</div>
			<a
				href="/settings/ai"
				class="text-center text-[11px] font-semibold text-[var(--ui-text-muted)] underline-offset-2 hover:underline"
			>
				Provider & privacy settings
			</a>
		</div>
	{:else if provider.builtIn && !signedIn && !AI_MOCK}
		<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-3">
			<p class="text-[12px] font-bold text-[var(--ui-text)]">Sign in to use built-in AI</p>
			<p class="mt-1 text-[11px] leading-snug text-[var(--ui-text-muted)]">
				Credits are tied to your Nostr account so usage can be metered per user. The editor itself
				works without signing in.
			</p>
			<a
				href="/welcome"
				class="mt-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-[var(--brand-fill)] px-3 py-2 text-[12px] font-bold text-white transition hover:bg-warm-600"
			>
				<Icon name="i-lucide-log-in" class="size-3.5" />
				Sign in
			</a>
		</div>
	{:else if aiBilling.open}
		<!-- Top-up view: packs → invoice/QR → confirmed. Never triggered by the AI. -->
		<div class="flex min-h-0 flex-1 flex-col gap-2.5">
			<div class="flex items-center gap-1.5">
				<button
					type="button"
					onclick={() => aiBilling.close()}
					aria-label="Back to chat"
					class="-ml-1 grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
				>
					<Icon name="i-lucide-chevron-left" class="size-3.5" />
				</button>
				<p class="min-w-0 flex-1 truncate text-[12.5px] font-bold text-[var(--ui-text)]">
					Add credits
				</p>
				<span class="shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
					⚡ {formatUnits(aiSession.balanceUnits)}
				</span>
			</div>

			<!-- Gifts stay visible even when credit packs fail to load. -->
			{#if !aiBilling.order}
				{#if aiBilling.giftsLoading && !aiBilling.gifts.length}
					<p class="text-[10px] text-[var(--ui-text-muted)]">Checking for gifts…</p>
				{:else if aiBilling.gifts.length}
					<div class="flex flex-col gap-1.5">
						<p class="text-[10px] font-bold tracking-wide text-[var(--ui-text-dimmed)] uppercase">
							Gifts for you
						</p>
						{#each aiBilling.gifts as gift (gift.id)}
							<div class="rounded-xl border border-warm-500/40 bg-warm-500/10 px-2.5 py-2">
								<div class="flex items-start gap-2">
									<div class="min-w-0 flex-1">
										<p class="truncate text-[11.5px] font-bold text-[var(--ui-text)]">
											{gift.title}
										</p>
										{#if gift.message}
											<p class="mt-0.5 text-[10px] leading-snug text-[var(--ui-text-muted)]">
												{gift.message}
											</p>
										{/if}
										<p class="mt-1 text-[10.5px] font-bold text-warm-600">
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
										class="shrink-0 rounded-lg bg-[var(--brand-fill)] px-2.5 py-1.5 text-[10.5px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
									>
										{aiBilling.claimingGiftId === gift.id ? 'Claiming…' : 'Claim'}
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
				{#if aiBilling.giftError}
					<p class="text-[10.5px] text-red-500">{aiBilling.giftError}</p>
				{/if}
			{/if}

			{#if aiBilling.loading && !aiBilling.packs.length}
				<p class="py-6 text-center text-[11px] text-[var(--ui-text-muted)]">
					Loading credit packs…
				</p>
			{:else if !aiBilling.packs.length}
				<div class="rounded-xl border border-red-500/30 bg-red-500/5 p-3">
					<p class="text-[11.5px] text-red-500">
						{aiBilling.error ?? 'Credit packs are unavailable right now.'}
					</p>
					<p class="mt-1.5 text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
						You can top up your credits directly on Bitdigo Console, then refresh your balance here.
					</p>
					<div class="mt-2.5 flex flex-wrap items-center gap-2">
						<a
							href={`${AI_CONSOLE_URL}/billing`}
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-fill)] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-warm-600"
						>
							Top up on Bitdigo Console
							<Icon name="i-lucide-external-link" class="size-3" />
						</a>
						<button
							type="button"
							onclick={() => void aiBilling.load()}
							class="rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text)]"
						>
							Try again
						</button>
					</div>
				</div>
			{:else if aiBilling.order}
				{@const order = aiBilling.order}
				{#if order.status === 'paid'}
					<div class="flex flex-col items-center gap-2 py-6 text-center">
						<span
							class="grid size-10 place-items-center rounded-full bg-green-500/15 text-green-500"
						>
							<Icon name="i-lucide-check" class="size-5" />
						</span>
						<p class="text-[12.5px] font-bold text-[var(--ui-text)]">Credits added</p>
						<p class="text-[11px] text-[var(--ui-text-muted)]">
							{Number(order.creditsToGrant).toLocaleString()} credits are now available.
						</p>
						<button
							type="button"
							onclick={() => aiBilling.close()}
							class="mt-1 rounded-lg bg-[var(--brand-fill)] px-3 py-1.5 text-[11.5px] font-bold text-white"
						>
							Back to chat
						</button>
					</div>
				{:else if order.status === 'manual_review'}
					<div class="flex flex-col items-center gap-2 py-6 text-center">
						<span class="grid size-10 place-items-center rounded-full bg-warm-500/15 text-warm-500">
							<Icon name="i-lucide-clock" class="size-5" />
						</span>
						<p class="text-[12.5px] font-bold text-[var(--ui-text)]">Slip received</p>
						<p class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
							Waiting for the payment to be verified. Credits appear automatically once approved.
						</p>
						<button
							type="button"
							onclick={() => void aiBilling.refreshOrder()}
							class="mt-1 rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text)]"
						>
							Check again
						</button>
					</div>
				{:else if order.status === 'expired' || order.status === 'failed'}
					<div class="rounded-xl border border-red-500/30 bg-red-500/5 p-3">
						<p class="text-[11.5px] text-red-500">
							{order.status === 'expired'
								? 'That invoice expired before payment.'
								: 'The payment could not be completed.'}
						</p>
						<button
							type="button"
							onclick={() => aiBilling.close()}
							class="mt-2 rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text)]"
						>
							Start again
						</button>
					</div>
				{:else}
					<p class="text-[11px] text-[var(--ui-text-muted)]">
						{Number(order.creditsToGrant).toLocaleString()} credits ·
						{order.rail === 'lightning' ? 'Lightning' : 'Bank transfer'}
					</p>

					{#if aiBilling.invoice}
						<div class="flex justify-center rounded-xl bg-white p-2">
							<QrCode
								value={aiBilling.invoice.toUpperCase()}
								label="Lightning invoice QR code"
								size={172}
							/>
						</div>
						<p
							class="rounded-lg bg-[var(--ui-bg)] px-2 py-1 font-mono text-[9px] break-all text-[var(--ui-text-dimmed)]"
						>
							{aiBilling.invoice.slice(0, 46)}…
						</p>
						<div class="flex gap-1.5">
							<button
								type="button"
								onclick={() => void copyInvoice()}
								class="flex-1 rounded-lg bg-[var(--ui-bg)] px-2 py-1.5 text-[11px] font-bold text-[var(--ui-text)]"
							>
								Copy invoice
							</button>
							<a
								href={`lightning:${aiBilling.invoice}`}
								class="flex flex-1 items-center justify-center rounded-lg bg-[var(--ui-bg)] px-2 py-1.5 text-[11px] font-bold text-[var(--ui-text)]"
							>
								Open wallet
							</a>
						</div>
					{:else if aiBilling.qrString}
						<div class="flex justify-center rounded-xl bg-white p-2">
							<QrCode
								value={aiBilling.qrString}
								label="Bank transfer QR code"
								size={172}
								theme="matrix"
								logo={null}
								accent={null}
							/>
						</div>
						<button
							type="button"
							onclick={() => slipInput?.click()}
							disabled={aiBilling.slipBusy}
							class="rounded-lg bg-[var(--ui-bg)] px-2 py-1.5 text-[11px] font-bold text-[var(--ui-text)] disabled:opacity-40"
						>
							{aiBilling.slipBusy ? 'Checking slip…' : 'Upload transfer slip'}
						</button>
						<input
							bind:this={slipInput}
							type="file"
							accept="image/*"
							class="hidden"
							onchange={onSlipPick}
						/>
						<p class="text-[10px] leading-snug text-[var(--ui-text-dimmed)]">
							Transfer with your banking app, then add the slip so it can be verified.
						</p>
					{/if}

					<div class="mt-auto flex gap-1.5">
						<button
							type="button"
							onclick={() => void aiBilling.refreshOrder()}
							class="flex-1 rounded-lg bg-[var(--brand-fill)] px-2 py-1.5 text-[11px] font-bold text-white"
						>
							I've paid
						</button>
						<button
							type="button"
							onclick={() => aiBilling.close()}
							class="rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text-muted)]"
						>
							Cancel
						</button>
					</div>
				{/if}
			{:else}
				<!-- Packs -->
				<div class="flex flex-col gap-1.5">
					{#each aiBilling.packs as pack (pack.id)}
						<button
							type="button"
							onclick={() => aiBilling.selectPack(pack.id)}
							aria-pressed={aiBilling.packId === pack.id}
							class="flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition {aiBilling.packId ===
							pack.id
								? 'border-warm-500 bg-warm-500/10'
								: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] hover:bg-[var(--ui-bg-accented)]'}"
						>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-[11.5px] font-bold text-[var(--ui-text)]">
									{pack.label}
								</span>
								<span class="block text-[10px] text-[var(--ui-text-muted)]">
									{Number(pack.credits).toLocaleString()} credits
								</span>
							</span>
							<span class="shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">
								{formatPackPrice(pack.prices[aiBilling.priceCurrency], aiBilling.priceCurrency)}
							</span>
						</button>
					{/each}
				</div>

				<!-- Rail: only what the service's paymentMethods allow-list offers -->
				{#if aiBilling.rails.length}
					<div class="grid gap-1.5 {aiBilling.rails.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}">
						{#if aiBilling.rails.includes('lightning')}
							<button
								type="button"
								onclick={() => aiBilling.selectRail('lightning')}
								aria-pressed={aiBilling.rail === 'lightning'}
								class="rounded-lg border px-2 py-1.5 text-[11px] font-bold transition {aiBilling.rail ===
								'lightning'
									? 'border-warm-500 bg-warm-500/10 text-warm-600'
									: 'border-[var(--ui-border-muted)] text-[var(--ui-text-muted)]'}"
							>
								Lightning
							</button>
						{/if}
						{#if aiBilling.rails.includes('bank_qr')}
							<button
								type="button"
								onclick={() => aiBilling.selectRail('bank_qr')}
								aria-pressed={aiBilling.rail === 'bank_qr'}
								class="rounded-lg border px-2 py-1.5 text-[11px] font-bold transition {aiBilling.rail ===
								'bank_qr'
									? 'border-warm-500 bg-warm-500/10 text-warm-600'
									: 'border-[var(--ui-border-muted)] text-[var(--ui-text-muted)]'}"
							>
								Bank QR
							</button>
						{/if}
					</div>

					{#if aiBilling.rail === 'bank_qr'}
						<div class="flex gap-1.5">
							{#each aiBilling.bankCurrencies as currency (currency)}
								<button
									type="button"
									onclick={() => aiBilling.selectCurrency(currency)}
									aria-pressed={aiBilling.currency === currency}
									class="flex-1 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition {aiBilling.currency ===
									currency
										? 'border-warm-500 text-warm-600'
										: 'border-[var(--ui-border-muted)] text-[var(--ui-text-muted)]'}"
								>
									{currency}
								</button>
							{/each}
						</div>
					{/if}

					<button
						type="button"
						onclick={() => void aiBilling.create()}
						disabled={aiBilling.creating || !aiBilling.canTopUp}
						class="mt-auto rounded-lg bg-[var(--brand-fill)] px-3 py-2 text-[12px] font-bold text-white transition hover:bg-warm-600 disabled:opacity-40"
					>
						{aiBilling.creating
							? 'Creating…'
							: aiBilling.rail === 'lightning'
								? `Pay ${aiBilling.priceLabel}`
								: `Show ${aiBilling.currency} QR · ${aiBilling.priceLabel}`}
					</button>
				{:else}
					<p
						class="rounded-lg border border-dashed border-[var(--ui-border-muted)] px-2.5 py-2 text-[10.5px] leading-snug text-[var(--ui-text-dimmed)]"
					>
						Top-ups are unavailable right now — the service has not enabled a payment rail.
					</p>
				{/if}
				{#if aiBilling.error}
					<p class="text-[10.5px] text-red-500">{aiBilling.error}</p>
				{/if}
			{/if}
		</div>
	{:else}
		<div class="flex min-h-0 flex-1 flex-col gap-2">
			<!-- Provider / credits row -->
			<div
				class="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5"
			>
				<Icon name={provider.icon} class="size-3.5 shrink-0 text-warm-500" />
				<div class="min-w-0 flex-1">
					<p class="truncate text-[11px] font-bold text-[var(--ui-text)]">{provider.label}</p>
					<p class="truncate text-[10px] text-[var(--ui-text-muted)]">{aiSettings.modelLabel}</p>
				</div>
				{#if provider.builtIn}
					<button
						type="button"
						onclick={() => void aiBilling.openSheet()}
						title={aiBilling.gifts.length ? 'Credits — a gift is waiting' : 'Credits — add more'}
						class="shrink-0 rounded-full bg-[var(--ui-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
					>
						{#if aiBilling.gifts.length}🎁{/if}
						⚡ {formatUnits(aiSession.balanceUnits)}
					</button>
				{/if}
			</div>

			<!-- Transcript -->
			<div
				bind:this={transcriptEl}
				onscroll={onTranscriptScroll}
				class="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] p-2"
			>
				{#if aiSession.empty}
					<div class="flex h-full flex-col items-center justify-center gap-2 px-2 py-6 text-center">
						<span class="grid size-9 place-items-center rounded-xl bg-warm-500/10 text-warm-500">
							<Icon name="i-lucide-sparkles" class="size-4.5" />
						</span>
						<p class="text-[12px] font-bold text-[var(--ui-text)]">Ask about your meme</p>
						<p class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
							Captions, timing ideas, or post copy. Edits arrive as suggestions you approve.
						</p>
					</div>
				{/if}

				{#each aiSession.items as item (item.id)}
					{#if item.role === 'user'}
						<div class="flex flex-col items-end gap-0.5">
							<p
								class="max-w-[92%] rounded-xl rounded-br-sm bg-warm-500/15 px-2.5 py-1.5 text-[11.5px] leading-snug whitespace-pre-wrap text-[var(--ui-text)]"
							>
								{item.text}
							</p>
							{#if item.attachedFrame}
								<span class="text-[9px] text-[var(--ui-text-dimmed)]">frame shared</span>
							{/if}
						</div>
					{:else if item.role === 'tool'}
						<div
							class="flex items-center gap-1.5 rounded-lg bg-[var(--ui-bg-muted)] px-2 py-1 text-[10.5px] {item.toolStatus ===
							'error'
								? 'text-red-500'
								: 'text-[var(--ui-text-muted)]'}"
						>
							<Icon
								name={item.toolStatus === 'error'
									? 'i-lucide-triangle-alert'
									: item.toolStatus === 'running'
										? 'i-lucide-wrench'
										: 'i-lucide-check'}
								class="size-3 shrink-0"
							/>
							<span class="min-w-0 flex-1 truncate">{item.text}</span>
							{#if item.toolStatus === 'running'}
								<span class="animate-pulse">…</span>
							{/if}
						</div>
					{:else}
						<div class="flex gap-1.5">
							<span
								class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md {item.status ===
								'error'
									? 'bg-red-500/10 text-red-500'
									: 'bg-warm-500/10 text-warm-500'}"
							>
								<Icon
									name={item.status === 'error' ? 'i-lucide-triangle-alert' : 'i-lucide-sparkles'}
									class="size-3"
								/>
							</span>
							<div class="min-w-0 flex-1">
								{#if item.status === 'error'}
									<p class="text-[11.5px] leading-relaxed whitespace-pre-wrap text-red-500">
										{item.text}
									</p>
								{:else}
									<div class="ai-md text-[11.5px] leading-relaxed text-[var(--ui-text)]">
										{#each parseMarkdown(item.text) as block, blockIndex (blockIndex)}
											{#if block.kind === 'paragraph'}
												<p>
													{#each block.lines as line, lineIndex (lineIndex)}
														{#if lineIndex}<br />{/if}
														{@render aiInline(line)}
													{/each}
												</p>
											{:else if block.kind === 'heading'}
												<p class="ai-heading">{@render aiInline(block.tokens)}</p>
											{:else if block.kind === 'list'}
												{#if block.ordered}
													<ol>
														{#each block.items as line, itemIndex (itemIndex)}
															<li>{@render aiInline(line)}</li>
														{/each}
													</ol>
												{:else}
													<ul>
														{#each block.items as line, itemIndex (itemIndex)}
															<li>{@render aiInline(line)}</li>
														{/each}
													</ul>
												{/if}
											{:else if block.kind === 'table'}
												<div class="ai-table">
													<table>
														<thead>
															<tr>
																{#each block.header as cell, cellIndex (cellIndex)}
																	<th style:text-align={block.align[cellIndex] ?? 'left'}>
																		{@render aiInline(cell)}
																	</th>
																{/each}
															</tr>
														</thead>
														<tbody>
															{#each block.rows as row, rowIndex (rowIndex)}
																<tr>
																	{#each row as cell, cellIndex (cellIndex)}
																		<td style:text-align={block.align[cellIndex] ?? 'left'}>
																			{@render aiInline(cell)}
																		</td>
																	{/each}
																</tr>
															{/each}
														</tbody>
													</table>
												</div>
											{:else if block.kind === 'code'}
												<pre><code>{block.text}</code></pre>
											{/if}
										{/each}
										{#if item.status === 'streaming'}<span class="animate-pulse text-warm-500"
												>▍</span
											>{/if}
									</div>
								{/if}
								{#if item.status === 'stopped'}
									<p class="mt-0.5 text-[10px] text-[var(--ui-text-dimmed)]">Stopped</p>
								{/if}
								{#if item.code === 'payment_required'}
									{#if provider.builtIn}
										<button
											type="button"
											onclick={() => void aiBilling.openSheet()}
											class="mt-1 rounded-md bg-warm-500/15 px-2 py-1 text-[10.5px] font-bold text-warm-600"
										>
											Add credits
										</button>
									{:else}
										<p class="mt-1 text-[10.5px] text-[var(--ui-text-muted)]">
											{provider.label} reported a billing problem on your account there.
										</p>
									{/if}
								{/if}
								{#if item.code === 'auth_error' && !provider.builtIn}
									<a
										href="/settings/ai"
										class="mt-1 inline-block rounded-md bg-[var(--ui-bg-muted)] px-2 py-1 text-[10.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
									>
										Add your {provider.label} key
									</a>
								{/if}
								{#if item.status === 'error' && item.code !== 'consent_required'}
									<button
										type="button"
										onclick={retry}
										disabled={aiSession.sending}
										class="mt-1 rounded-md bg-[var(--ui-bg-muted)] px-2 py-1 text-[10.5px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										Try again
									</button>
								{/if}
							</div>
						</div>
					{/if}
				{/each}
			</div>

			<!-- Quick prompts -->
			{#if aiSession.empty}
				<div class="flex shrink-0 flex-wrap gap-1.5">
					{#if aiConsent.state.scopes.audio}
						<button
							type="button"
							onclick={() =>
								void submit('Transcribe this clip and propose captions from what is said')}
							class="rounded-full border border-warm-500/40 bg-warm-500/10 px-2 py-1 text-[10.5px] font-semibold text-warm-600 transition hover:bg-warm-500/15"
						>
							Caption from audio
						</button>
					{/if}
					{#each QUICK_PROMPTS as prompt (prompt)}
						<button
							type="button"
							onclick={() => void submit(prompt)}
							class="rounded-full border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1 text-[10.5px] font-semibold text-[var(--ui-text-muted)] transition hover:border-warm-500/40 hover:text-[var(--ui-text)]"
						>
							{prompt}
						</button>
					{/each}
				</div>
			{/if}

			<!-- 402 recovery: credits ran out. -->
			{#if aiSession.needsTopUp}
				<button
					type="button"
					onclick={() => void aiBilling.openSheet()}
					class="flex items-center gap-1.5 rounded-lg border border-warm-500/40 bg-warm-500/10 px-2 py-1.5 text-[11px] font-bold text-warm-600"
				>
					<Icon name="i-lucide-zap" class="size-3.5" />
					Not enough credits — add credits
				</button>
			{/if}

			<!-- External MCP tool: non-read-only calls need a Run decision. -->
			{#if aiApprovals.pendingTool}
				{@const run = aiApprovals.pendingTool}
				<div
					class="max-h-[45%] shrink-0 overflow-y-auto rounded-xl border p-2.5 {run.destructive
						? 'border-red-500/40 bg-red-500/5'
						: 'border-primary-500/40 bg-primary-500/5'}"
				>
					<div class="flex items-center gap-1.5">
						<Icon name="i-lucide-plug" class="size-3.5 shrink-0 text-primary-500" />
						<p class="min-w-0 flex-1 truncate text-[11.5px] font-bold text-[var(--ui-text)]">
							Run external tool?
						</p>
					</div>
					<p class="mt-1 truncate text-[10.5px] text-[var(--ui-text-muted)]">
						{run.serverName} · {run.toolName}
					</p>
					<pre
						class="mt-1 max-h-20 overflow-auto rounded-md bg-[var(--ui-bg)] p-1.5 font-mono text-[9.5px] leading-snug whitespace-pre-wrap text-[var(--ui-text-muted)]">{JSON.stringify(
							run.args
						).slice(0, 400)}</pre>
					<div class="mt-2 flex items-center gap-1.5">
						<button
							type="button"
							onclick={() => aiApprovals.approveTool()}
							class="rounded-lg bg-[var(--accent-fill)] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:opacity-90"
						>
							Run
						</button>
						<button
							type="button"
							onclick={() => aiApprovals.rejectTool()}
							class="rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
						>
							Cancel
						</button>
						<span class="ml-auto truncate text-[9.5px] text-[var(--ui-text-dimmed)]">
							Sends to {run.serverName}
						</span>
					</div>
				</div>
			{/if}

			<!-- Approval card: the only path from a proposal to the project. -->
			{#if aiApprovals.pending}
				{@const pending = aiApprovals.pending}
				<div
					class="max-h-[45%] shrink-0 overflow-y-auto rounded-xl border p-2.5 {pending.batch
						.destructive
						? 'border-red-500/40 bg-red-500/5'
						: 'border-warm-500/45 bg-warm-500/5'}"
				>
					<div class="flex items-center gap-1.5">
						<Icon
							name={pending.batch.destructive ? 'i-lucide-triangle-alert' : 'i-lucide-list-checks'}
							class="size-3.5 shrink-0 {pending.batch.destructive
								? 'text-red-500'
								: 'text-warm-500'}"
						/>
						<p class="min-w-0 flex-1 truncate text-[11.5px] font-bold text-[var(--ui-text)]">
							{pending.batch.title}
						</p>
					</div>
					<ul class="mt-1.5 max-h-24 space-y-0.5 overflow-y-auto">
						{#each pending.lines as line, index (index)}
							<li class="truncate text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
								· {line}
							</li>
						{/each}
					</ul>
					{#if aiApprovals.error}
						<p class="mt-1 text-[10.5px] text-red-500">{aiApprovals.error}</p>
					{/if}
					<div class="mt-2 flex items-center gap-1.5">
						<button
							type="button"
							onclick={() => aiApprovals.apply()}
							class="rounded-lg bg-[var(--brand-fill)] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-warm-600"
						>
							Apply
						</button>
						<button
							type="button"
							onclick={() => aiApprovals.reject()}
							class="rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
						>
							Cancel
						</button>
						{#if canPreview}
							<button
								type="button"
								onclick={() => aiApprovals.togglePreview()}
								aria-pressed={aiApprovals.previewing}
								class="ml-auto rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition {aiApprovals.previewing
									? 'bg-warm-500/15 text-warm-600'
									: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
							>
								{aiApprovals.previewing ? 'Hide preview' : 'Preview'}
							</button>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Composer: pinned to the bottom of the panel column. -->
			<div
				class="sticky bottom-0 z-10 shrink-0 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-1.5"
			>
				<textarea
					bind:value={draft}
					onkeydown={onKeydown}
					rows="2"
					placeholder="Ask to caption, time, or write post copy…"
					class="w-full resize-none bg-transparent px-1.5 py-1 text-[12px] leading-snug text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-dimmed)]"
				></textarea>
				<div class="flex items-center justify-between gap-1.5 px-0.5">
					<span class="truncate text-[9.5px] text-[var(--ui-text-dimmed)]">
						{AI_MOCK
							? 'Mock mode · no network'
							: provider.builtIn
								? `Zero retention · ${serviceHost}`
								: `Your key · ${providerHost}`}
					</span>
					{#if aiSession.sending}
						<button
							type="button"
							onclick={() => aiSession.stop()}
							class="flex items-center gap-1 rounded-lg bg-[var(--ui-bg)] px-2 py-1 text-[11px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-accented)]"
						>
							<Icon name="i-lucide-square" class="size-3" />
							Stop
						</button>
					{:else}
						<button
							type="button"
							onclick={() => void submit()}
							disabled={!draft.trim()}
							aria-label="Send message"
							class="grid size-7 place-items-center rounded-lg bg-[var(--brand-fill)] text-white transition hover:bg-warm-600 disabled:opacity-40"
						>
							<Icon name="i-lucide-arrow-up" class="size-3.5" />
						</button>
					{/if}
				</div>
			</div>

			{#if aiSession.items.length}
				<button
					type="button"
					onclick={() => aiSession.clear()}
					class="shrink-0 self-start text-[10.5px] font-semibold text-[var(--ui-text-dimmed)] transition hover:text-[var(--ui-text-muted)]"
				>
					Clear conversation
				</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	/* Assistant Markdown tokens (rendered as Svelte elements, never HTML). */
	.ai-md p {
		margin: 0 0 0.5em;
	}
	.ai-md p:last-child {
		margin-bottom: 0;
	}
	.ai-md strong {
		font-weight: 700;
		color: var(--ui-text);
	}
	.ai-md .ai-heading {
		margin: 0.15em 0 0.4em;
		font-weight: 700;
		font-size: 1.02em;
		color: var(--ui-text);
	}
	.ai-md ul,
	.ai-md ol {
		margin: 0 0 0.55em;
		padding-left: 1.15em;
	}
	.ai-md ul {
		list-style: disc;
	}
	.ai-md ol {
		list-style: decimal;
	}
	.ai-md li {
		margin: 0.1em 0;
	}
	.ai-md code {
		border-radius: 0.25em;
		background: var(--ui-bg-muted);
		padding: 0.05em 0.3em;
		font-family: ui-monospace, 'SF Mono', Menlo, monospace;
		font-size: 0.92em;
	}
	.ai-md pre {
		margin: 0 0 0.55em;
		overflow-x: auto;
		border-radius: 0.5em;
		background: var(--ui-bg-muted);
		padding: 0.5em 0.6em;
	}
	.ai-md pre code {
		background: transparent;
		padding: 0;
	}
	.ai-md .ai-table {
		margin: 0 0 0.55em;
		overflow-x: auto;
	}
	.ai-md table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.96em;
	}
	.ai-md th,
	.ai-md td {
		border-bottom: 1px solid var(--ui-border-muted);
		padding: 0.3em 0.45em;
		vertical-align: top;
	}
	.ai-md th {
		background: var(--ui-bg-muted);
		font-weight: 700;
		color: var(--ui-text);
	}
	.ai-md tbody tr:last-child td {
		border-bottom: none;
	}
</style>
