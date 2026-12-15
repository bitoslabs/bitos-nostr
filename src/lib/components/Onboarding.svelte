<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { generateSecretKey } from 'nostr-tools/pure';
	import { nsecEncode } from 'nostr-tools/nip19';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { identity } from '$lib/nostr/identity.svelte';
	import { relays } from '$lib/nostr/relays.svelte';
	import { hasNip07Extension } from '$lib/auth/signer';
	import Button from '$lib/components/ui/Button.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import QrCode from '$lib/components/ui/QrCode.svelte';
	import { bytesToHex, hexToBytes } from '$lib/nostr/hex';

	let mode = $state<'intro' | 'create' | 'import'>('intro');
	let secret = $state('');
	let busy = $state(false);
	let createdNsec = $state<string | null>(null);
	let createdSkHex = $state<string | null>(null);
	let copied = $state(false);

	// NIP-07 extension + NIP-46 remote signer
	let hasExtension = $state(false);
	let showRemote = $state(false);
	let bunkerInput = $state('');
	let connectUri = $state<string | null>(null);
	let connectBusy = $state(false);
	let connectController: AbortController | null = null;

	onMount(() => {
		hasExtension = hasNip07Extension();
	});

	onDestroy(() => connectController?.abort());

	function authChallenge(url: string) {
		toasts.info(`Signer approval needed: ${url}`, 6000);
	}

	async function doExtension() {
		busy = true;
		try {
			await identity.loginWithExtension();
			relays.load();
			toasts.success('Signed in with your extension');
			await goto('/');
		} catch (e) {
			toasts.error((e as Error).message || 'Extension sign-in failed');
		} finally {
			busy = false;
		}
	}

	async function doBunker() {
		if (!bunkerInput.trim()) return;
		busy = true;
		try {
			await identity.loginWithBunker(bunkerInput.trim(), authChallenge);
			relays.load();
			toasts.success('Connected with a remote signer');
			await goto('/');
		} catch (e) {
			toasts.error((e as Error).message || 'Could not connect the remote signer');
		} finally {
			busy = false;
		}
	}

	async function doNostrConnect() {
		connectController?.abort();
		const controller = new AbortController();
		connectController = controller;
		connectUri = null;
		connectBusy = true;
		try {
			if (!relays.ready) relays.load();
			await identity.loginWithNostrConnect({
				relays: relays.writeUrls.length ? relays.writeUrls : relays.urls,
				signal: controller.signal,
				onUri: (uri) => (connectUri = uri),
				onAuth: authChallenge
			});
			toasts.success('Connected with a remote signer');
			await goto('/');
		} catch (e) {
			if (!controller.signal.aborted) {
				toasts.error((e as Error).message || 'Could not connect the signer app');
			}
		} finally {
			if (connectController === controller) {
				connectController = null;
				connectBusy = false;
			}
		}
	}

	function cancelNostrConnect() {
		connectController?.abort();
		connectController = null;
		connectUri = null;
		connectBusy = false;
	}

	function create() {
		busy = true;
		try {
			const skHex = bytesToHex(generateSecretKey());
			createdSkHex = skHex;
			createdNsec = nsecEncode(hexToBytes(skHex));
			toasts.success('New Nostr identity generated');
		} catch (e) {
			toasts.error((e as Error).message);
		} finally {
			busy = false;
		}
	}

	async function finishCreate() {
		if (!createdSkHex) return;
		identity.importSecret(createdSkHex);
		relays.load();
		await goto('/');
	}

	async function doImport() {
		busy = true;
		try {
			identity.importSecret(secret);
			relays.load();
			toasts.success('Identity imported');
			await goto('/');
		} catch (e) {
			toasts.error((e as Error).message);
		} finally {
			busy = false;
		}
	}

	async function copyNsec() {
		if (!createdNsec) return;
		await navigator.clipboard.writeText(createdNsec);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	$effect(() => {
		if (!identity.ready || !identity.current) return;
		if (mode === 'create' && createdNsec) return;
		void goto('/');
	});
</script>

<div class="grid min-h-screen place-items-center p-5">
	<div class="w-full max-w-md">
		<!-- Brand -->
		<div class="mb-7 flex flex-col items-center text-center">
			<img
				src="/icons/bitos-logo-animated.svg"
				alt=""
				aria-hidden="true"
				width="399"
				height="268"
				class="h-16 w-auto dark:hidden"
			/>
			<img
				src="/icons/bitos-logo-animated-dark.svg"
				alt=""
				aria-hidden="true"
				width="399"
				height="268"
				class="hidden h-16 w-auto dark:block"
			/>
			<h1 class="font-display text-[26px] font-bold tracking-tight">Welcome to BitOS</h1>
			<p class="mt-1.5 text-[13.5px] text-[var(--ui-text-muted)]">
				A local-first Nostr client. Your keys never leave this device.
			</p>
		</div>

		<div class="surface-card p-5">
			{#if mode === 'intro'}
				<div class="space-y-2.5">
					<Button
						block
						size="md"
						color="primary"
						icon="i-lucide-puzzle"
						onclick={doExtension}
						disabled={busy || !hasExtension}
					>
						{busy ? 'Connecting…' : 'Continue with browser extension'}
					</Button>
					{#if !hasExtension}
						<p
							class="flex items-center justify-center gap-1.5 text-center text-[11.5px] text-[var(--tone-warning-text)]"
						>
							<Icon name="i-lucide-info" class="size-3.5 shrink-0" />
							No NIP-07 extension detected.
							<a
								href="https://getalby.com"
								target="_blank"
								rel="noopener"
								class="font-semibold underline"
							>
								Install Alby
							</a>
						</p>
					{/if}
					<Button
						block
						size="md"
						color="neutral"
						variant="subtle"
						icon="i-lucide-key-round"
						onclick={() => (mode = 'import')}
					>
						I already have a key
					</Button>
					<Button
						block
						size="md"
						color="neutral"
						variant="subtle"
						icon="i-lucide-sparkles"
						onclick={() => {
							create();
							mode = 'create';
						}}
						disabled={busy}
					>
						Create a new identity
					</Button>

					<div class="flex items-center gap-3 py-1">
						<div class="h-px flex-1 bg-[var(--ui-border-muted)]"></div>
						<span
							class="text-[10px] font-semibold tracking-wider text-[var(--ui-text-muted)] uppercase"
						>
							or use a remote signer
						</span>
						<div class="h-px flex-1 bg-[var(--ui-border-muted)]"></div>
					</div>

					{#if !showRemote}
						<Button
							block
							size="md"
							color="neutral"
							variant="subtle"
							icon="i-lucide-plug-zap"
							onclick={() => (showRemote = true)}
						>
							Use a remote signer (NIP-46)
						</Button>
					{:else}
						<div class="space-y-3 rounded-xl border border-[var(--ui-border)] p-3">
							<div class="flex items-center justify-between">
								<span class="text-[12px] font-semibold text-[var(--ui-text)]">Remote signer</span>
								<button
									type="button"
									class="text-[11px] font-semibold text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
									onclick={() => {
										cancelNostrConnect();
										showRemote = false;
									}}
								>
									Close
								</button>
							</div>

							{#if connectUri}
								<div class="flex flex-col items-center">
									<QrCode
										value={connectUri}
										size={180}
										logo={null}
										accent={null}
										label="Signer connection QR"
									/>
									<p class="mt-2 text-center text-[11px] text-[var(--ui-text-muted)]">
										Scan with a NIP-46 signer app (Amber, nsec.app, …) or open the link.
									</p>
									<a
										href={connectUri}
										class="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--ui-link)]"
									>
										<Icon name="i-lucide-external-link" class="size-3" /> Open signer app
									</a>
									<button
										type="button"
										class="mt-2 text-[11px] font-semibold text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
										onclick={cancelNostrConnect}
									>
										Cancel
									</button>
								</div>
							{:else}
								<label class="block">
									<span class="mb-1 block text-[11.5px] font-semibold text-[var(--ui-text-muted)]">
										Bunker URL
									</span>
									<Input
										bind:value={bunkerInput}
										icon="i-lucide-link"
										placeholder="bunker://…?relay=wss://…"
										class="w-full font-mono text-[11.5px]"
									/>
								</label>
								<Button
									color="primary"
									variant="soft"
									block
									size="sm"
									disabled={busy || !bunkerInput.trim()}
									onclick={doBunker}
								>
									<Icon name="i-lucide-plug-zap" class="size-4" /> Connect bunker
								</Button>
								<div class="flex items-center gap-3">
									<div class="h-px flex-1 bg-[var(--ui-border-muted)]"></div>
									<span
										class="text-[10px] font-semibold tracking-wider text-[var(--ui-text-muted)] uppercase"
									>
										or
									</span>
									<div class="h-px flex-1 bg-[var(--ui-border-muted)]"></div>
								</div>
								<Button
									color="neutral"
									variant="subtle"
									block
									size="sm"
									disabled={busy || connectBusy}
									onclick={doNostrConnect}
								>
									<Icon name="i-lucide-qr-code" class="size-4" />
									{connectBusy ? 'Waiting for signer…' : 'Connect with signer app'}
								</Button>
								<p class="text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
									Your key stays inside the signer app. This device only holds a disposable
									connection key.
								</p>
							{/if}
						</div>
					{/if}
				</div>
				<p
					class="mt-4 flex items-start gap-2 rounded-lg bg-[var(--ui-bg-muted)] p-3 text-[12px] leading-relaxed text-[var(--ui-text-muted)]"
				>
					<Icon
						name="i-lucide-shield-check"
						class="mt-0.5 size-4 shrink-0 text-primary-600 dark:text-primary-400"
					/>
					BitOS is decentralized. There's no signup — your
					<span class="font-semibold">private key</span> <em>is</em> your account. Back it up somewhere
					safe; we can't recover it.
				</p>
			{:else if mode === 'create' && createdNsec}
				<div class="space-y-4">
					<div>
						<p class="mb-1.5 block text-[12px] font-semibold text-[var(--ui-text-muted)]">
							Your private key (nsec) — back this up
						</p>
						<div class="flex gap-2">
							<Input bind:value={createdNsec} readonly class="w-full font-mono text-[12px]" />
							<Button
								square
								size="md"
								color="neutral"
								variant="subtle"
								onclick={copyNsec}
								icon={copied ? 'i-lucide-check' : 'i-lucide-copy'}
							/>
						</div>
						<p class="mt-2 text-[11.5px] text-[var(--tone-warning-text)]">
							Treat this like a password. Anyone with it can post and message as you.
						</p>
					</div>
					<Button
						block
						size="md"
						color="primary"
						icon="i-lucide-arrow-right"
						onclick={finishCreate}
					>
						Continue to BitOS
					</Button>
					<button
						type="button"
						class="w-full text-center text-[12px] text-[var(--ui-text-muted)] hover:text-[var(--ui-text-muted)]"
						onclick={() => {
							mode = 'intro';
							createdNsec = null;
							createdSkHex = null;
						}}
					>
						← Back
					</button>
				</div>
			{:else if mode === 'import'}
				<div class="space-y-3">
					<Input
						bind:value={secret}
						icon="i-lucide-key-round"
						placeholder="nsec1… or 64-char hex"
						class="w-full font-mono text-[12.5px]"
					/>
					<Button
						block
						size="md"
						color="primary"
						icon="i-lucide-log-in"
						onclick={doImport}
						disabled={busy || !secret.trim()}
					>
						Import key
					</Button>
					<button
						type="button"
						class="w-full text-center text-[12px] text-[var(--ui-text-muted)] hover:text-[var(--ui-text-muted)]"
						onclick={() => (mode = 'intro')}
					>
						← Back
					</button>
				</div>
			{/if}
		</div>

		<p class="mt-5 text-center text-[11px] text-[var(--ui-text-muted)]">
			Powered by the Nostr protocol · NIP-01 · NIP-04 · NIP-19
		</p>
		<nav
			class="mt-2 flex items-center justify-center gap-3 text-[11px] font-semibold text-[var(--ui-text-muted)]"
		>
			<a href="/about" class="transition hover:text-primary-500">About</a>
			<span aria-hidden="true">·</span>
			<a href="/privacy" class="transition hover:text-primary-500">Privacy</a>
			<span aria-hidden="true">·</span>
			<a href="/terms" class="transition hover:text-primary-500">Terms</a>
		</nav>
	</div>
</div>
