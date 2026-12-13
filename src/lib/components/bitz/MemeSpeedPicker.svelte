<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import { MAX_SPEED_WINDOWS, MIN_RATE, MAX_RATE, type SpeedWindow } from '$lib/meme/speed-track';

	/** Rate chips: 0.5× slow-mo through 2× speed-up (browser-safe span). */
	const RATES = [0.5, 0.75, 1.25, 1.5, 2] as const;

	/**
	 * MemeSpeedPicker — timed speed-ramp windows (Meme Pack V1 Layer 2:
	 * Slow Motion / Speed Up). Tap a rate to start a window at the playhead;
	 * rows list the track with per-window rate re-pick + delete. Pure
	 * controls: the parent owns `windows` via onAdd/onRate/onRemove, exactly
	 * like the FX picker.
	 *
	 * `inline` renders the body straight into the studio tool panel.
	 */
	let {
		id,
		inline = false,
		windows,
		durationSec,
		stageSeconds,
		timelineActive,
		busy = false,
		onAdd,
		onRate,
		onRemove,
		onEnableTimeline
	}: {
		id: string;
		inline?: boolean;
		windows: SpeedWindow[];
		/** Current playhead in seconds (window start when adding). */
		stageSeconds: number;
		/** Expert timeline on — windows without it would never show. */
		timelineActive: boolean;
		/** Clip/export duration in seconds (window end default). */
		durationSec: number;
		busy?: boolean;
		onAdd: (rate: number, atMs: number) => void;
		onRate: (index: number, rate: number) => void;
		onRemove: (index: number) => void;
		/** Offered when the timeline is off — activation lives in the parent. */
		onEnableTimeline?: () => void;
	} = $props();

	function fmt(ms: number): string {
		return `${(ms / 1000).toFixed(1)}s`;
	}
</script>

{#snippet body()}
	<div class={inline ? 'flex flex-col gap-2.5' : 'w-64 max-w-[80vw] p-2'}>
		<p
			class="text-[11px] leading-snug font-semibold text-[var(--ui-text-muted)] {inline
				? ''
				: 'px-1 pb-1.5 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase'}"
		>
			{timelineActive
				? 'Tap a rate — it starts at the playhead'
				: 'Speed ramps are timed — turn on the timeline to place them'}
		</p>
		{#if !timelineActive && onEnableTimeline}
			<button
				type="button"
				onclick={onEnableTimeline}
				class="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-warm-500/12 text-[12px] font-bold text-[var(--brand-text)] transition hover:bg-warm-500/20"
			>
				<Icon name="i-lucide-timer" class="size-4" />
				Enable timeline
			</button>
		{/if}
		<div class="flex flex-wrap gap-1.5">
			{#each RATES as r (r)}
				<button
					type="button"
					disabled={busy || !timelineActive || windows.length >= MAX_SPEED_WINDOWS}
					onclick={() => onAdd(r, Math.round(stageSeconds * 1000))}
					class="rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 font-mono text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-50"
					title={r < 1 ? `Slow-mo ${r}×` : `Speed-up ${r}×`}
				>
					{r}×
				</button>
			{/each}
		</div>
		{#if windows.length}
			<div class="flex flex-col gap-1.5 {inline ? '' : 'mt-1 max-h-44 overflow-y-auto'}">
				<p class="text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase">
					On the timeline
				</p>
				{#each windows as win, i (i)}
					<div
						class="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5"
					>
						<span class="min-w-0 flex-1">
							<span
								class="font-mono text-[11.5px] font-bold {win.rate < 1
									? 'text-sky-500'
									: 'text-[var(--brand-text)]'}"
							>
								{win.rate}×
							</span>
							<span class="ml-1 font-mono text-[10px] text-[var(--ui-text-muted)]">
								{fmt(win.startMs)}–{fmt(win.endMs)}
							</span>
						</span>
						{#each RATES as r (r)}
							<button
								type="button"
								aria-label={`Set ${r}×`}
								onclick={() => onRate(i, r)}
								class="grid size-5 place-items-center rounded-full font-mono text-[9.5px] font-bold transition {win.rate ===
								r
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--brand-text)]'}"
							>
								{r}
							</button>
						{/each}
						<button
							type="button"
							onclick={() => onRemove(i)}
							aria-label="Remove speed window"
							class="grid size-5 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
						>
							<Icon name="i-lucide-x" class="size-3" />
						</button>
					</div>
				{/each}
			</div>
		{/if}
		<p class="text-[10px] leading-snug text-[var(--ui-text-muted)]">
			Ramps ride on top of the base speed — rates clamp to {MIN_RATE}×–{MAX_RATE}×{durationSec > 0
				? `; the clip runs ${durationSec.toFixed(1)}s`
				: ''}.
		</p>
	</div>
{/snippet}

{#if inline}
	{@render body()}
{:else}
	<Popover
		{id}
		float
		placement="top-start"
		width="auto"
		label="Speed ramps"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-gauge" class="size-3.5" />
			Speed
			{#if windows.length}
				<span
					class="rounded-full bg-warm-500/20 px-1.5 text-[10px] font-extrabold text-[var(--brand-text)]"
				>
					{windows.length}
				</span>
			{/if}
		{/snippet}
		{@render body()}
	</Popover>
{/if}
