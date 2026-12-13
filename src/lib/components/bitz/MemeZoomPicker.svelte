<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import { formatDuration } from '$lib/utils/format';
	import { MAX_ZOOM_WINDOWS, type ZoomWindow } from '$lib/meme/zoom-track';

	/**
	 * MemeZoomPicker — punch-in zoom windows (remix wire `z`). A punch zooms
	 * the stage around its center for a short window; preview = export
	 * (composeZoomWithFraming + zoomTransformAt in the render path).
	 *
	 * Pure controls: the parent owns `windows` via onAdd/onFactor/onRemove,
	 * exactly like the FX and speed pickers. `inline` renders the body
	 * straight into the studio tool panel.
	 */
	let {
		id,
		inline = false,
		windows,
		stageSeconds,
		timelineActive,
		busy = false,
		onAdd,
		onRemove,
		onFactor,
		onEnableTimeline
	}: {
		id: string;
		inline?: boolean;
		windows: ZoomWindow[];
		/** Current playhead in seconds (punch start when adding). */
		stageSeconds: number;
		/** Timeline on — punches without a clock would never show. */
		timelineActive: boolean;
		busy?: boolean;
		onAdd: () => void;
		onRemove: (index: number) => void;
		onFactor: (index: number, factor: number) => void;
		/** Offered when the timeline is off — activation lives in the parent. */
		onEnableTimeline?: () => void;
	} = $props();

	const atCap = $derived(windows.length >= MAX_ZOOM_WINDOWS);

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
			Punch in on the hit — windows play live and bake into the export.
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
		<button
			type="button"
			disabled={!timelineActive || busy || atCap}
			onclick={onAdd}
			class="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-fill)] text-[12px] font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-40"
			title={atCap ? `Zoom punches cap out at ${MAX_ZOOM_WINDOWS}` : undefined}
		>
			<Icon name="i-lucide-plus" class="size-4" />
			Add punch at {formatDuration(stageSeconds)}
		</button>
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
							<span class="block text-[11.5px] font-bold text-[var(--ui-text)]">
								Zoom {win.factor}×
							</span>
							<span class="block font-mono text-[10px] text-[var(--ui-text-muted)]">
								{fmt(win.startMs)}–{fmt(win.endMs)}
							</span>
						</span>
						<input
							type="range"
							min="1.25"
							max="4"
							step="0.25"
							value={win.factor}
							aria-label="Zoom factor"
							oninput={(e) => onFactor(i, Number((e.currentTarget as HTMLInputElement).value))}
							class="h-1 w-16 accent-warm-500"
						/>
						<button
							type="button"
							onclick={() => onRemove(i)}
							aria-label="Remove zoom punch"
							class="grid size-6 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
						>
							<Icon name="i-lucide-x" class="size-3.5" />
						</button>
					</div>
				{/each}
			</div>
		{:else}
			<p class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
				No punches yet — scrub to the moment, then add one. Default is 1.5s at 2×.
			</p>
		{/if}
		<p class="text-[10px] text-[var(--ui-text-muted)]">
			{windows.length}/{MAX_ZOOM_WINDOWS} windows · centered punch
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
		label="Zoom punches"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-zoom-in" class="size-3.5" />
			Zoom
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
