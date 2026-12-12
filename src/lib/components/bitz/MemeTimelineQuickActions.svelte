<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { formatDuration } from '$lib/utils/format';

	/**
	 * MemeTimelineQuickActions — the timeline's action bar.
	 *
	 * Standard-editor grammar: a small number of grouped, quiet controls plus
	 * ONE hero action (Auto Meme). Earlier this was a single row of eleven
	 * differently-coloured chips — clip tools, insert tools, a volume slider
	 * and a mode switch all reading as peers. Now:
	 *
	 *   [ clip edits ]  |  [ insert at playhead ]        [ timeline mode ] [ Auto Meme ]
	 *
	 * Source replacement lives in the source bar under the stage, and the
	 * source-clip level lives in the Sound card — neither is a timeline action.
	 */
	let {
		busy,
		mediaKind,
		timelineActive,
		stageSeconds,
		selectedOverlayId,
		selectedLayerId,
		expertTimeline,
		hasSelectedClip,
		canDeleteClip,
		onEnableExpert,
		onSplitVideo,
		onDeleteClip,
		onCutVideo,
		onSplitSelected,
		onAddCaption,
		onAddSound,
		onAutoMeme,
		autoMemeReady = false,
		analyzing = false,
		insertExtra
	}: {
		busy: boolean;
		mediaKind: 'image' | 'video' | null;
		timelineActive: boolean;
		stageSeconds: number;
		selectedOverlayId: string | null;
		selectedLayerId: string | null;
		expertTimeline: boolean;
		hasSelectedClip: boolean;
		canDeleteClip: boolean;
		onEnableExpert: () => void;
		onSplitVideo: () => void;
		onDeleteClip: () => void;
		onCutVideo: (side: 'before' | 'after') => void;
		onSplitSelected: () => void;
		onAddCaption: () => void;
		onAddSound: () => void;
		/** Build (if needed) + surface the suggestion ladder — the one-tap
		 *  Auto Meme entry (`analyzing` drives its spinner). */
		onAutoMeme: () => void;
		autoMemeReady?: boolean;
		analyzing?: boolean;
		/** Extra insert-at-playhead controls (image layer, poster) owned by the
		 *  parent — rendered inside the same group so the toolbar stays one row. */
		insertExtra?: Snippet;
	} = $props();

	/** Quiet toolbar control — monochrome on purpose: only Auto Meme and the
	 *  destructive delete are allowed an accent here. */
	const QUIET =
		'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]';

	const hasSelection = $derived(timelineActive && (!!selectedOverlayId || !!selectedLayerId));
</script>

<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
	{#if mediaKind === 'video'}
		<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Clip edits">
			{#if expertTimeline}
				<button
					type="button"
					onclick={onSplitVideo}
					disabled={busy}
					title="Split the selected clip at the playhead (S)"
					class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
				>
					<Icon name="i-lucide-scissors" class="size-3.5" /> Split
				</button>
				{#if canDeleteClip}
					<button
						type="button"
						onclick={onDeleteClip}
						disabled={busy || !hasSelectedClip}
						title="Delete the selected clip"
						class="flex items-center gap-1 rounded-full bg-red-500/10 px-2.5 py-1 text-[10.5px] font-bold text-red-600 transition hover:bg-red-500/20 disabled:opacity-40"
					>
						<Icon name="i-lucide-trash-2" class="size-3.5" /> Remove clip
					</button>
				{/if}
			{:else}
				<button
					type="button"
					onclick={() => onCutVideo('before')}
					disabled={busy}
					title="Keep the start — end the export window at the playhead"
					class="flex items-center gap-1 rounded-full {QUIET} px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-40"
				>
					<Icon name="i-lucide-scissors" class="size-3.5" /> End here
				</button>
				<button
					type="button"
					onclick={() => onCutVideo('after')}
					disabled={busy}
					title="Keep the end — start the export window at the playhead"
					class="flex items-center gap-1 rounded-full {QUIET} px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-40"
				>
					<Icon name="i-lucide-scissors" class="size-3.5" /> Start here
				</button>
			{/if}
			{#if hasSelection}
				<button
					type="button"
					onclick={onSplitSelected}
					disabled={busy}
					title="Split the selected caption or image layer at the playhead"
					class="flex items-center gap-1 rounded-full {QUIET} px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-40"
				>
					<Icon name="i-lucide-split" class="size-3.5" /> Split selection
				</button>
			{/if}
		</div>

		<span class="hidden h-5 w-px bg-[var(--ui-border-muted)] sm:block" aria-hidden="true"></span>
	{/if}

	<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Insert at playhead">
		<button
			type="button"
			onclick={onAddCaption}
			disabled={busy}
			title="Add a caption with a 2s window starting at the playhead"
			class="flex items-center gap-1 rounded-full {QUIET} px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-40"
		>
			<Icon name="i-lucide-captions-plus" class="size-3.5" /> Caption @ {formatDuration(
				stageSeconds
			)}
		</button>
		<button
			type="button"
			onclick={onAddSound}
			disabled={busy || !mediaKind}
			title="Add a sound cue at the playhead"
			class="flex items-center gap-1 rounded-full {QUIET} px-2.5 py-1 text-[10.5px] font-bold transition disabled:opacity-40"
		>
			<Icon name="i-lucide-music-plus" class="size-3.5" /> Sound @ {formatDuration(stageSeconds)}
		</button>
		{@render insertExtra?.()}
	</div>

	<div class="ml-auto flex flex-wrap items-center gap-1.5">
		{#if mediaKind === 'video' && !expertTimeline}
			<!-- One-way mode switch: once the cut list exists, the Expert clips
			     panel IS the timeline, so the chip becomes a "go expert" entry
			     only and never an inert pressed button. -->
			<button
				type="button"
				onclick={onEnableExpert}
				title="Enable multi-clip editing: split, reorder and delete clips"
				class="flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
			>
				<Icon name="i-lucide-list-tree" class="size-3.5" />
				Expert timeline
			</button>
		{/if}
		<button
			type="button"
			onclick={onAutoMeme}
			disabled={busy || !mediaKind || analyzing}
			title="Generate 3 editable timelines — captions, cues and punch-in zooms from your audio, analyzed on-device"
			class="flex items-center gap-1 rounded-full bg-gradient-to-r from-primary-500/15 to-warm-500/15 px-3 py-1 text-[10.5px] font-bold text-primary-600 transition hover:from-primary-500/25 hover:to-warm-500/25 disabled:opacity-40"
		>
			<Icon
				name={analyzing ? 'i-lucide-loader-circle' : 'i-lucide-wand-sparkles'}
				class="size-3.5 {analyzing ? 'animate-spin' : ''}"
			/>
			{#if analyzing}Analyzing…{:else if autoMemeReady}Auto Meme ✓{:else}Auto Meme{/if}
		</button>
	</div>
</div>
