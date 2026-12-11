<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import HashViz from '$lib/components/ui/HashViz.svelte';
	import PowSlider from '$lib/components/ui/PowSlider.svelte';
	import type { PowProgress } from '$lib/nostr/feed.svelte';
	import {
		powEstimateLabel as estimateLabel,
		powPrefs,
		powTierFor
	} from '$lib/stores/pow-prefs.svelte';
	import { cn } from '$lib/utils/cn';

	/**
	 * Shared NIP-13 Proof-of-Work panel used by every composer (post, reply,
	 * story, meme, bitz).
	 *
	 * UX contract: one glance, one tap. Three effort presets carry
	 * plain-language labels and device-calibrated time estimates; the effort
	 * rail below them is always visible (no hidden "fine-tune" mode) and is a
	 * real slider — thick filled track, grabbable thumb, live value bubble —
	 * with ±1 steppers for precision and named thresholds marked on the rail.
	 * A short "What is this?" explainer answers the inevitable question. While
	 * publishing, the panel switches to a calm, bigger telemetry view: the live
	 * zero-prefix receipt, an odds-based progress bar (mining is memoryless, so
	 * the honest percent is the chance a valid hash already landed),
	 * hashrate/elapsed/ETA chips, and a prominent cancel. The mining itself
	 * runs in the PoW worker via feed.post/feed.reply; the parent feeds
	 * `progress` + `mining` back in.
	 *
	 * `mini` renders the collapsed comment/reply variant: one slim bar with the
	 * same rail (0–30 bits, 1-bit steps) between a label that opens the full
	 * panel and a live bits/estimate readout. While mining it becomes a live
	 * progress pill (odds fill, best/target bits, ✕ cancel).
	 */
	let {
		pow = $bindable(0),
		mining = false,
		progress = null,
		max = 30,
		compact = false,
		/** Collapsed single-bar variant for comment/reply inputs: a slim pill
		 * that expands to this same panel on tap. */
		mini = false,
		oncancel
	}: {
		pow?: number;
		mining?: boolean;
		/** Live worker stats; null while idle. */
		progress?: PowProgress | null;
		max?: number;
		/** Slightly tighter paddings for inline contexts (replies). */
		compact?: boolean;
		/** Collapsed single-bar variant for comment/reply inputs. */
		mini?: boolean;
		oncancel?: () => void;
	} = $props();

	/** Semantic effort presets — the default path. The slider is for power users. */
	const PRESETS = [
		{
			id: 'instant',
			label: 'Instant',
			icon: 'i-lucide-zap',
			bits: 0,
			hint: 'No mining — publishes right away.'
		},
		{
			id: 'shielded',
			label: 'Shielded',
			icon: 'i-lucide-shield-check',
			bits: 20,
			hint: 'Anti-spam mining — a few seconds.'
		},
		{
			id: 'forged',
			label: 'Forged',
			icon: 'i-lucide-pickaxe',
			bits: 24,
			hint: 'Heavy mining — for posts that matter.'
		}
	] as const;

	let about = $state(false);
	/** Collapsed-pill state for the `mini` variant — tap to reveal the panel. */
	let open = $state(false);

	const activePreset = $derived(PRESETS.find((preset) => preset.bits === pow) ?? null);

	/** Named rank bands (shared with every other PoW surface) so any value
	 * reads like a rank ladder — never a bare "custom". */
	const tier = $derived(powTierFor(pow));
	const effCompact = $derived(compact || mini);

	// Device-calibrated time estimates (hashrate is measured live while mining).
	const calibrated = $derived(powPrefs.state.lastHashrate > 0);

	function nudgePow(delta: number) {
		if (mining) return;
		pow = Math.min(max, Math.max(0, pow + delta));
	}

	function applyPreset(bits: number) {
		if (!mining) pow = bits;
		// Mini flow: bar → tap → preset → done. Picking a level collapses
		// straight back to the slim bar so the comment box stays light.
		if (mini) open = false;
	}

	const effortLabel = $derived(pow === 0 ? 'no mining' : (tier?.label ?? 'Custom').toLowerCase());

	// Mining telemetry: odds-based progress, ETA and a live nonce.
	const expectedHashes = $derived(2 ** pow);
	const percent = $derived(
		progress && expectedHashes > 0
			? Math.min(99.5, (1 - Math.exp(-progress.hashes / expectedHashes)) * 100)
			: 0
	);
	const etaMs = $derived.by(() => {
		if (!progress || progress.hashrate <= 0) return 0;
		return (Math.max(0, expectedHashes - progress.hashes) / progress.hashrate) * 1000;
	});
	const nonceHex = $derived(
		progress ? Number.parseInt(progress.nonce, 10).toString(16).padStart(8, '0') : ''
	);
	const hashvizBits = $derived(mining && progress ? progress.best : pow);
	/** How many leading hex zeros the mined ID will show (4 bits each). */
	const zeroPrefix = $derived('0'.repeat(Math.min(Math.floor(pow / 4), 8)));

	// Live receipt: the best candidate hash, leading zeros glowing. Re-mounts
	// (pops) each time a longer zero prefix lands.
	const liveChars = $derived(progress?.bestHash ? progress.bestHash.slice(0, 14) : '');
	const liveZeroCount = $derived(
		progress ? Math.min(Math.floor(progress.best / 4), liveChars.length) : 0
	);
	const liveZeros = $derived(liveChars.slice(0, liveZeroCount));
	const liveRest = $derived(liveChars.slice(liveZeroCount));

	// ---- Collapsed mini-bar state -------------------------------------------
	const miniIcon = $derived(
		pow === 0 ? 'i-lucide-zap' : (tier?.icon ?? 'i-lucide-sliders-horizontal')
	);
	const miniStatus = $derived(
		mining && progress ? `${progress.best}/${pow} bits · ${Math.floor(percent)}%` : null
	);
	/** Compact live readout next to the mini rail. */
	const miniReadout = $derived(pow === 0 ? 'off' : `${pow} bits · ${estimateLabel(pow)}`);
	/** Tighter variant for phone widths, so the rail keeps most of the pill. */
	const miniReadoutShort = $derived(pow === 0 ? 'off' : `${pow}b · ${estimateLabel(pow)}`);

	function formatHashrate(rate: number) {
		return rate >= 1_000_000
			? `${(rate / 1_000_000).toFixed(1)} MH/s`
			: rate >= 1_000
				? `${(rate / 1_000).toFixed(1)} kH/s`
				: `${Math.max(1, Math.round(rate))} H/s`;
	}

	function formatDuration(ms: number) {
		const total = Math.max(0, Math.round(ms / 1000));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
	}
</script>

{#if mini && !open}
	<!-- ================= Mini variant: one slim tappable bar ================= -->
	{#if mining}
		<!-- Mining pill: odds-fill background + live best/target + cancel. -->
		<div class="mt-2 flex items-center gap-1.5">
			<button
				type="button"
				onclick={() => (open = true)}
				aria-label="Show mining details"
				class="relative min-w-0 flex-1 overflow-hidden rounded-full border border-[color-mix(in_oklab,var(--ui-color-primary-500)_25%,transparent)] bg-primary-500/5 px-3 py-2 text-left transition hover:border-[color-mix(in_oklab,var(--ui-color-primary-500)_45%,transparent)]"
			>
				<span
					class="absolute inset-y-0 left-0 bg-[color-mix(in_oklab,var(--ui-color-primary-500)_12%,transparent)] transition-[width] duration-150 ease-out"
					style="width:{percent}%"
					aria-hidden="true"
				></span>
				<span class="relative flex items-center gap-2">
					<Icon
						name="i-lucide-pickaxe"
						class="pow-pick-swing size-3.5 shrink-0 text-[var(--ui-color-primary-500)]"
					/>
					<span class="min-w-0 flex-1 truncate text-[11.5px] font-bold text-[var(--ui-text)]">
						Mining {miniStatus ?? `0/${pow} bits`}
					</span>
					<Icon
						name="i-lucide-chevron-down"
						class="size-3.5 shrink-0 text-[var(--ui-text-dimmed)]"
					/>
				</span>
				<span
					class="sr-only"
					role="progressbar"
					aria-label="Mining progress"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow={Math.floor(percent)}>{Math.floor(percent)}%</span
				>
			</button>
			{#if oncancel}
				<button
					type="button"
					onclick={oncancel}
					aria-label="Cancel mining"
					title="Cancel mining"
					class="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--ui-border-accented)] text-[var(--ui-text-muted)] transition hover:border-[var(--tone-error-text)] hover:text-[var(--tone-error-text)] active:scale-95"
				>
					<Icon name="i-lucide-x" class="size-3.5" />
				</button>
			{/if}
		</div>
	{:else}
		<!-- Picker pill: the rail itself is the control (drag or tap anywhere on
		     it); the label on the left and the readout on the right both open the
		     full panel for presets, telemetry and the explainer. On phones the
		     rail drops to its own full-width row — a 78px rail is not draggable. -->
		<div
			class={cn(
				'mt-2 flex w-full flex-col gap-0.5 rounded-2xl border px-2.5 py-1.5 transition sm:flex-row sm:items-center sm:gap-2 sm:rounded-full sm:px-2.5 sm:py-1.5',
				pow > 0
					? 'border-[color-mix(in_oklab,var(--ui-color-primary-500)_25%,transparent)] bg-primary-500/5'
					: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)]/50'
			)}
		>
			<div class="flex items-center justify-between gap-1.5 sm:contents">
				<button
					type="button"
					onclick={() => (open = true)}
					aria-expanded={false}
					title="Proof of Work — presets and details"
					class="order-1 flex shrink-0 items-center gap-1.5 rounded-full px-1 py-0.5 transition hover:text-[var(--ui-color-primary-500)] active:scale-95"
				>
					<Icon
						name={miniIcon}
						class={cn(
							'size-4 shrink-0',
							pow > 0 ? 'text-[var(--ui-color-primary-500)]' : 'text-[var(--ui-text-dimmed)]'
						)}
					/>
					<span
						class={cn(
							'text-[11.5px] font-bold whitespace-nowrap',
							pow > 0 ? 'text-[var(--ui-text)]' : 'text-[var(--ui-text-muted)]'
						)}
					>
						PoW
						<span class="hidden sm:inline">
							{pow > 0 ? `· ${tier?.label ?? 'Custom'}` : 'off'}
						</span>
					</span>
				</button>

				<button
					type="button"
					onclick={() => (open = true)}
					aria-expanded={false}
					title="Proof of Work — presets and details"
					class="order-3 flex shrink-0 items-center gap-1 rounded-full px-1 py-0.5 transition hover:text-[var(--ui-color-primary-500)] active:scale-95"
				>
					<span
						class={cn(
							'hidden font-mono text-[10.5px] whitespace-nowrap sm:inline',
							pow > 0 ? 'font-semibold text-[var(--ui-text-muted)]' : 'text-[var(--ui-text-dimmed)]'
						)}
					>
						{pow > 0 ? miniReadout : 'drag to mine'}
					</span>
					<span
						class={cn(
							'font-mono text-[10.5px] whitespace-nowrap sm:hidden',
							pow > 0 ? 'font-semibold text-[var(--ui-text-muted)]' : 'text-[var(--ui-text-dimmed)]'
						)}
					>
						{pow > 0 ? miniReadoutShort : 'drag to mine'}
					</span>
					<Icon
						name="i-lucide-chevron-down"
						class="size-3.5 shrink-0 text-[var(--ui-text-dimmed)]"
					/>
				</button>
			</div>

			<!-- Effort rail: same bit scale and algorithm as the full panel. Full
			     width on phones, between the labeled sides from sm up. -->
			<PowSlider
				bind:bits={pow}
				{max}
				size="sm"
				disabled={mining}
				bubble={false}
				label="Proof of Work effort — drag to set bits"
				class="order-2 w-full sm:min-w-0 sm:flex-1"
			/>
		</div>
	{/if}
{:else}
	<div
		class={cn(
			'rounded-xl border border-primary-500/15 bg-primary-500/5',
			effCompact ? 'mt-2 p-2.5 sm:p-3' : 'mt-2.5 p-3 sm:mt-3 sm:p-4'
		)}
	>
		<!-- Header: identity + live difficulty readout (+ cancel while mining). -->
		<div class="flex items-start justify-between gap-3">
			<div class="flex min-w-0 items-center gap-2">
				<span
					class="grid size-8 shrink-0 place-items-center rounded-lg bg-[color-mix(in_oklab,var(--ui-color-primary-500)_12%,transparent)] text-[var(--ui-color-primary-500)]"
				>
					<Icon name="i-lucide-pickaxe" class={cn('size-4', mining && 'pow-pick-swing')} />
				</span>
				<div class="min-w-0">
					<p class="text-[13px] leading-tight font-bold text-[var(--ui-text)]">Proof of Work</p>
					<p class="mt-0.5 hidden text-[11px] text-[var(--ui-text-dimmed)] sm:block">
						{mining
							? 'Mining your note — keep this tab open.'
							: 'Add anti-spam effort — free, mined in your browser.'}
					</p>
				</div>
			</div>
			<div class="flex shrink-0 items-center gap-2.5">
				{#if mini}
					<button
						type="button"
						onclick={() => (open = false)}
						aria-label="Hide Proof of Work options"
						title="Hide options"
						class="grid size-8 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] active:scale-95"
					>
						<Icon name="i-lucide-chevron-up" class="size-4" />
					</button>
				{/if}
				<!-- One tap for "what am I looking at?" — the explainer opens in place. -->
				<button
					type="button"
					onclick={() => (about = !about)}
					aria-expanded={about}
					aria-label="What is Proof of Work?"
					title="What is Proof of Work?"
					class="grid size-8 shrink-0 place-items-center rounded-full text-[var(--ui-text-dimmed)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-color-primary-500)] active:scale-95"
				>
					<Icon name="i-lucide-circle-help" class="size-4" />
				</button>
				<div class="text-right leading-tight">
					<span class="block font-mono text-base font-bold sm:text-lg">
						<span class="text-[var(--ui-color-primary-500)]">{pow}</span>
						<span class="text-[11px] font-semibold text-[var(--ui-text-muted)]"> bits</span>
					</span>
					<span class="text-[10px] text-[var(--ui-text-dimmed)]">{effortLabel}</span>
				</div>
				{#if mining && oncancel}
					<button
						type="button"
						onclick={oncancel}
						class="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--ui-border-accented)] px-3 py-2 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:border-[var(--tone-error-text)] hover:text-[var(--tone-error-text)] active:scale-95"
					>
						<Icon name="i-lucide-square" class="size-3.5" />
						Cancel
					</button>
				{/if}
			</div>
		</div>

		<!-- The inevitable question, answered in plain words. Lives above the
		     state branches so it also works while mining. -->
		{#if about}
			<div
				class="mt-2.5 rounded-lg bg-[var(--ui-bg-muted)] p-2.5 text-[11px] leading-relaxed text-[var(--ui-text-muted)]"
			>
				<p>
					Before publishing, your browser solves a tiny hashing puzzle. The note's ID then starts
					with zeros — <span class="font-semibold text-[var(--ui-text)]"
						>proof that real work went into it</span
					>. Relays use that proof to welcome your note and filter out cheap spam bots — no
					accounts, no fees.
				</p>
				<p class="mt-1.5">
					More bits = stronger proof, longer wait. Mining runs in a background worker — just keep
					this tab open while it finishes.
				</p>
			</div>
		{/if}

		{#if mining}
			<!-- ================= Mining: big, calm telemetry ================= -->
			<HashViz bits={hashvizBits} {mining} class="hash-viz-lg mt-3" />
			{#if progress}
				<!-- Live receipt: the best candidate's zero prefix growing in real time. -->
				<p
					class="mt-2 flex items-baseline font-mono text-[12px]"
					aria-label="Best candidate hash so far"
				>
					{#key liveZeroCount}
						<span class="pow-live-zeros">{liveZeros}</span>
					{/key}
					{#if liveZeroCount > 0}
						<span class="text-[var(--ui-text-dimmed)]" aria-hidden="true">·</span>
					{/if}
					<span class="text-[var(--ui-text-dimmed)]">{liveRest}…</span>
					<span class="ml-1.5 font-sans text-[10px] text-[var(--ui-text-dimmed)]">
						best {progress.best}/{pow} bits
					</span>
				</p>

				<!-- Odds-based progress: mining is memoryless, so the percent shown is
			     the chance a valid hash has already landed. -->
				<div class="mt-2.5 flex items-center gap-3">
					<div
						class="h-2 flex-1 overflow-hidden rounded-full bg-[var(--ui-bg-muted)]"
						role="progressbar"
						aria-label="Mining progress"
						aria-valuemin="0"
						aria-valuemax="100"
						aria-valuenow={Math.floor(percent)}
					>
						<div
							class="h-full rounded-full bg-primary-500 transition-[width] duration-150 ease-out"
							style="width:{percent}%"
						></div>
					</div>
					<span
						class="w-11 shrink-0 text-right font-mono text-[15px] font-bold text-[var(--ui-color-primary-500)]"
					>
						{Math.floor(percent)}%
					</span>
				</div>

				<div class="mt-2 flex flex-wrap items-center gap-1.5">
					<span
						class="inline-flex items-center gap-1 rounded-full bg-[var(--ui-bg-muted)] px-2 py-1 font-mono text-[10px] text-[var(--ui-text-muted)]"
						title="Hashing speed of this device"
					>
						<Icon name="i-lucide-gauge" class="size-3 text-[var(--ui-text-dimmed)]" />
						{formatHashrate(progress.hashrate)}
					</span>
					<span
						class="inline-flex items-center gap-1 rounded-full bg-[var(--ui-bg-muted)] px-2 py-1 font-mono text-[10px] text-[var(--ui-text-muted)]"
						title="Time spent mining"
					>
						<Icon name="i-lucide-timer" class="size-3 text-[var(--ui-text-dimmed)]" />
						{formatDuration(progress.elapsedMs)}
					</span>
					<span
						class="inline-flex items-center gap-1 rounded-full bg-[var(--ui-bg-muted)] px-2 py-1 font-mono text-[10px] text-[var(--ui-text-muted)]"
						title="Estimated time remaining"
					>
						<Icon name="i-lucide-hourglass" class="size-3 text-[var(--ui-text-dimmed)]" />
						≈ {formatDuration(etaMs)} left
					</span>
				</div>

				<div
					class="mt-2 flex items-center justify-between font-mono text-[10px] text-[var(--ui-text-dimmed)]"
				>
					<span>{progress.hashes.toLocaleString()} hashes</span>
					<span class="mining-nonce text-primary-500" aria-hidden="true">0x{nonceHex}</span>
				</div>
			{:else}
				<p class="mt-3 flex items-center gap-1.5 text-[11px] text-[var(--ui-text-dimmed)]">
					<Icon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
					Starting the miner…
				</p>
			{/if}
		{:else}
			<!-- ================= Choosing: one-tap presets + always-on rail ===== -->
			<div
				class="mt-2.5 grid grid-cols-3 gap-1.5"
				role="radiogroup"
				aria-label="Proof of Work effort"
			>
				{#each PRESETS as preset (preset.id)}
					<button
						type="button"
						role="radio"
						aria-checked={activePreset?.id === preset.id}
						title={preset.hint}
						onclick={() => applyPreset(preset.bits)}
						class={cn(
							'flex min-w-0 items-center gap-1.5 rounded-lg border px-1.5 py-1.5 text-left transition active:scale-[0.97] sm:gap-2 sm:px-2 sm:py-2',
							activePreset?.id === preset.id
								? 'border-[color-mix(in_oklab,var(--ui-color-primary-500)_50%,transparent)] bg-[color-mix(in_oklab,var(--ui-color-primary-500)_13%,transparent)] text-[var(--ui-color-primary-500)] shadow-[0_0_16px_-6px_color-mix(in_oklab,var(--ui-color-primary-500)_45%,transparent)]'
								: 'border-[var(--ui-border-muted)] text-[var(--ui-text-muted)] hover:border-[color-mix(in_oklab,var(--ui-color-primary-500)_25%,transparent)] hover:bg-[color-mix(in_oklab,var(--ui-color-primary-500)_5%,transparent)] hover:text-[var(--ui-color-primary-500)]'
						)}
					>
						<Icon name={preset.icon} class="size-[17px] shrink-0 sm:size-[19px]" />
						<span class="min-w-0 leading-tight">
							<span class="block truncate text-[11px] font-bold sm:text-[12px]">
								{preset.label}
							</span>
							{#if preset.bits === 0}
								<span class="block truncate font-mono text-[9px] text-[var(--ui-text-dimmed)]">
									no mining
								</span>
							{:else}
								<!-- Phone widths get bits and time on two tiny lines; a single
								     "20b · ≈ 2 s" line truncates in a 90px card. -->
								<span class="block font-mono text-[9px] text-[var(--ui-text-dimmed)] sm:hidden">
									{preset.bits}b
								</span>
								<span class="block font-mono text-[9px] text-[var(--ui-text-dimmed)] sm:hidden">
									{estimateLabel(preset.bits)}
								</span>
								<span
									class="hidden truncate font-mono text-[9.5px] text-[var(--ui-text-dimmed)] sm:block"
								>
									{preset.bits}b · {estimateLabel(preset.bits)}
								</span>
							{/if}
						</span>
					</button>
				{/each}
			</div>

			<!-- The exact bits are no longer hidden behind a disclosure: the rail is
			     a real slider, flanked by ±1 steppers for precise, tap-only use. -->
			<div class="mt-2.5 flex items-center gap-1">
				<button
					type="button"
					onclick={() => nudgePow(-1)}
					disabled={pow <= 0 || mining}
					aria-label="Lower difficulty by one bit"
					title="One bit less"
					class="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--ui-border-muted)] text-[var(--ui-text-muted)] transition hover:border-[color-mix(in_oklab,var(--ui-color-primary-500)_35%,transparent)] hover:text-[var(--ui-color-primary-500)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
				>
					<Icon name="i-lucide-minus" class="size-4" />
				</button>
				<PowSlider
					bind:bits={pow}
					{max}
					disabled={mining}
					label="Proof of Work difficulty"
					class="min-w-0 flex-1"
				/>
				<button
					type="button"
					onclick={() => nudgePow(1)}
					disabled={pow >= max || mining}
					aria-label="Raise difficulty by one bit"
					title="One bit more"
					class="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--ui-border-muted)] text-[var(--ui-text-muted)] transition hover:border-[color-mix(in_oklab,var(--ui-color-primary-500)_35%,transparent)] hover:text-[var(--ui-color-primary-500)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
				>
					<Icon name="i-lucide-plus" class="size-4" />
				</button>
			</div>

			<!-- One line of context instead of two stacked paragraphs: what happens
			     on publish, plus the shape of the mined ID. -->
			<div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
				<!-- Decorative on phones: the "00000" text below already says it all. -->
				<HashViz bits={hashvizBits} {mining} class="hidden sm:inline-flex" />
				<p class="min-w-0 flex-1 text-[10.5px] leading-snug text-[var(--ui-text-dimmed)]">
					{#if pow > 0}
						<span class="font-mono font-semibold text-[var(--ui-text-muted)]"
							>ID {zeroPrefix}·xxxx…</span
						>
						— mined after you post, {estimateLabel(pow)}{calibrated
							? ' on this device'
							: ' (estimate)'}.
					{:else}
						<span class="font-semibold text-[var(--ui-text-muted)]">Publishes instantly.</span>
						<button
							type="button"
							onclick={() => applyPreset(20)}
							class="font-semibold text-[var(--ui-color-primary-500)] underline decoration-dotted underline-offset-2 hover:decoration-solid"
							>Shielded · 20 bits</button
						>
						keeps spam bots out.
					{/if}
				</p>
			</div>
		{/if}

		{#if !mining && pow > 20}
			<p class="mt-2 flex items-center gap-1.5 text-[10.5px] text-warm-500">
				<Icon name="i-lucide-triangle-alert" class="size-3.5 shrink-0" />
				High difficulty may take noticeably longer to mine — you can cancel anytime.
			</p>
		{/if}
	</div>
{/if}
