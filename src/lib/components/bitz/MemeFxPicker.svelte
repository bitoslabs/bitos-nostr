<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import {
		FRAME_FX_LABELS,
		FRAME_FX_IDS,
		MAX_FX_WINDOWS,
		type FrameFxId,
		type FrameFxWindow
	} from '$lib/meme/fx-track';

	/**
	 * MemeFxPicker — timed frame-FX windows (Meme Pack V1 Layer 2). Tap an
	 * effect to start a window at the playhead; rows list the track with
	 * per-window delete + strength. Pure controls: the parent owns the
	 * `windows` state via onAdd/onRemove/onIntensity, exactly like the look
	 * picker owns nothing but `onPick`.
	 *
	 * `inline` renders the body straight into the studio tool panel (no
	 * popover); the default keeps the compact popover trigger.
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
		onRemove,
		onIntensity,
		onEnableTimeline
	}: {
		id: string;
		inline?: boolean;
		windows: FrameFxWindow[];
		/** Current playhead in seconds (window start when adding). */
		stageSeconds: number;
		/** Expert timeline on — windows without it would never show. */
		timelineActive: boolean;
		/** Clip/export duration in seconds (window end default). */
		durationSec: number;
		busy?: boolean;
		onAdd: (fx: FrameFxId, atMs: number) => void;
		onRemove: (index: number) => void;
		onIntensity: (index: number, intensity: number) => void;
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
				? 'Tap an effect — it starts at the playhead'
				: 'Effects are timed — turn on the timeline to place them'}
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
			{#each FRAME_FX_IDS as fx (fx)}
				<button
					type="button"
					disabled={busy || !timelineActive || windows.length >= MAX_FX_WINDOWS}
					onclick={() => onAdd(fx, Math.round(stageSeconds * 1000))}
					class="rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-50"
					title={FRAME_FX_LABELS[fx]}
				>
					{FRAME_FX_LABELS[fx]}
				</button>
			{/each}
		</div>
		<p class="text-[10px] leading-snug text-[var(--ui-text-muted)]">
			Windows run on the clip timeline{durationSec > 0
				? ` — ${durationSec.toFixed(1)}s total`
				: ''}.
		</p>
		{#if windows.length}
			<div class="flex flex-col gap-1.5 {inline ? '' : 'mt-1 max-h-44 overflow-y-auto'}">
				<p class="text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase">
					On the timeline
				</p>
				{#each windows as win, i (i)}
					<div
						class="flex items-center gap-2 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-2 py-1.5"
					>
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[11.5px] font-bold text-[var(--ui-text)]">
								{FRAME_FX_LABELS[win.fx]}
							</span>
							<span class="block font-mono text-[10px] text-[var(--ui-text-muted)]">
								{fmt(win.startMs)}–{fmt(win.endMs)}
							</span>
						</span>
						<input
							type="range"
							min="0.1"
							max="1"
							step="0.1"
							value={win.intensity}
							aria-label={`${FRAME_FX_LABELS[win.fx]} intensity`}
							oninput={(e) => onIntensity(i, Number((e.currentTarget as HTMLInputElement).value))}
							class="h-1 w-16 accent-warm-500"
						/>
						<button
							type="button"
							onclick={() => onRemove(i)}
							aria-label={`Remove ${FRAME_FX_LABELS[win.fx]}`}
							class="grid size-6 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
						>
							<Icon name="i-lucide-x" class="size-3.5" />
						</button>
					</div>
				{/each}
			</div>
		{/if}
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
		label="Frame FX"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-wand-sparkles" class="size-3.5" />
			FX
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
