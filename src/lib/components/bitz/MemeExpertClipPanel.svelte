<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import {
		clipDipSec,
		clipDissolveSec,
		clipFreezeSec,
		clipsExportDurationSec,
		type VideoClip
	} from '$lib/meme/video-clips';
	import type { SpeedWindow } from '$lib/meme/speed-track';
	import { formatDuration } from '$lib/utils/format';

	let {
		clips,
		selectedId = $bindable(null),
		rate = 1,
		speedWindows = [],
		onSelect,
		onMove,
		onFreeze,
		onDip,
		onDissolve,
		onExit
	}: {
		clips: VideoClip[];
		selectedId: string | null;
		/** Base playback rate + ramps: the panel reports the REAL export length. */
		rate?: number;
		speedWindows?: SpeedWindow[];
		onSelect: (clip: VideoClip, index: number) => void;
		onMove: (direction: -1 | 1) => void;
		/** Set (or clear with 0) the selected clip's held frame. */
		onFreeze?: (clipId: string, freezeSec: number) => void;
		/** Set (or clear with 0) the selected clip's opening dip. */
		onDip?: (clipId: string, dipSec: number, dipTo: 'black' | 'white') => void;
		/** Set (or clear with 0) the selected clip's cross-dissolve. */
		onDissolve?: (clipId: string, dissolveSec: number) => void;
		/** Leave expert mode: collapse the cut list back into one trim window. */
		onExit?: () => void;
	} = $props();

	const selected = $derived(clips.find((clip) => clip.id === selectedId) ?? null);
	/** The first clip has nothing to transition FROM — a dip/dissolve there is
	 *  a silent no-op, so the rows explain that instead of accepting a click. */
	const selectedIsFirst = $derived(
		selected ? clips.findIndex((clip) => clip.id === selected.id) === 0 : true
	);
	const exportSec = $derived(clipsExportDurationSec(clips, speedWindows, rate));
	const FREEZE_STEPS = [0, 0.5, 1, 2, 3];
	const DIP_STEPS = [0, 0.3, 0.5, 1];
	const DISSOLVE_STEPS = [0, 0.3, 0.5, 1];
</script>

<div class="mt-2 rounded-lg border border-violet-500/20 bg-violet-500/5 p-2">
	<div class="mb-1 flex items-center justify-between gap-2">
		<p class="text-[10px] font-bold tracking-wider text-violet-700 uppercase">Expert clips</p>
		<div class="flex items-center gap-2">
			<span class="text-[10px] text-[var(--ui-text-dimmed)]">
				{clips.length} clips · {formatDuration(exportSec)} export · in this order
			</span>
			{#if onExit}
				<button
					type="button"
					onclick={onExit}
					title="Back to a single trim window — clears the clip list (⌘Z restores it)"
					class="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:bg-violet-500/10 hover:text-violet-600"
				>
					Simple
				</button>
			{/if}
		</div>
	</div>
	<div class="flex flex-wrap gap-1">
		{#each clips as clip, index (clip.id)}
			{@const freeze = clipFreezeSec(clip)}
			<button
				type="button"
				onclick={() => onSelect(clip, index)}
				class="rounded-md border px-2 py-1 text-left text-[10px] font-bold transition {selectedId ===
				clip.id
					? 'border-violet-500 bg-violet-500 text-white'
					: 'border-violet-500/20 bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:border-violet-500/50'}"
				title="Select clip {index + 1}{freeze ? ` · holds ${freeze}s` : ''}"
			>
				{index + 1} · {clip.startSec.toFixed(1)}–{clip.endSec.toFixed(1)}s
				{#if freeze}
					<span class="ml-1 opacity-80">❄{freeze}s</span>
				{/if}
				{#if clipDipSec(clip) > 0}
					<span class="ml-1 opacity-80">◐{clipDipSec(clip)}s</span>
				{/if}
				{#if clipDissolveSec(clip) > 0}
					<span class="ml-1 opacity-80">⇄{clipDissolveSec(clip)}s</span>
				{/if}
			</button>
		{/each}
	</div>
	{#if selected}
		<div class="mt-1.5 flex gap-1">
			<button
				type="button"
				onclick={() => onMove(-1)}
				class="rounded px-2 py-1 text-[10px] font-bold text-violet-700 hover:bg-violet-500/10"
			>
				<Icon name="i-lucide-arrow-left" class="mr-0.5 inline size-3" />Earlier
			</button>
			<button
				type="button"
				onclick={() => onMove(1)}
				class="rounded px-2 py-1 text-[10px] font-bold text-violet-700 hover:bg-violet-500/10"
			>
				Later<Icon name="i-lucide-arrow-right" class="ml-0.5 inline size-3" />
			</button>
		</div>
		<!-- Freeze frame: hold this clip's last frame. Export-only time, so the
		     export length above is the honest number. -->
		{#if onFreeze}
			<div class="mt-1.5 flex items-center gap-1">
				<span
					class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
					title="Hold this clip's last frame for longer"
				>
					<Icon name="i-lucide-snowflake" class="size-3" /> Freeze
				</span>
				{#each FREEZE_STEPS as step (step)}
					<button
						type="button"
						onclick={() => onFreeze?.(selected.id, step)}
						aria-pressed={clipFreezeSec(selected) === step}
						aria-label={step === 0 ? 'No freeze' : `Freeze ${step} seconds`}
						class="rounded px-1.5 py-0.5 text-[10px] font-bold transition {clipFreezeSec(
							selected
						) === step
							? 'bg-violet-500 text-white'
							: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:bg-violet-500/10'}"
					>
						{step === 0 ? 'Off' : `${step}s`}
					</button>
				{/each}
				{#if clipFreezeSec(selected) > 0 && !FREEZE_STEPS.includes(clipFreezeSec(selected) as never)}
					<span class="font-mono text-[10px] text-violet-700">{clipFreezeSec(selected)}s</span>
				{/if}
			</div>
		{/if}
		<!-- Transition: dip to black/white as this clip comes in. Overlaps the
		     picture, so the export length above never moves. -->
		{#if selectedIsFirst && (onDip || onDissolve)}
			<p class="mt-1.5 text-[10px] leading-snug text-[var(--ui-text-muted)]">
				This is the first clip — dips and dissolves need a clip before it.
			</p>
		{:else}
			{#if onDip}
				<div class="mt-1.5 flex items-center gap-1">
					<span
						class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
						title="Dip to black or white as this clip comes in"
					>
						<Icon name="i-lucide-circle-dot" class="size-3" /> Dip
					</span>
					{#each DIP_STEPS as step (step)}
						<button
							type="button"
							onclick={() =>
								onDip?.(selected.id, step, selected.dipTo === 'white' ? 'white' : 'black')}
							aria-pressed={clipDipSec(selected) === step}
							aria-label={step === 0 ? 'No dip' : `Dip ${step} seconds`}
							class="rounded px-1.5 py-0.5 text-[10px] font-bold transition {clipDipSec(
								selected
							) === step
								? 'bg-violet-500 text-white'
								: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:bg-violet-500/10'}"
						>
							{step === 0 ? 'Off' : `${step}s`}
						</button>
					{/each}
					<button
						type="button"
						onclick={() =>
							onDip?.(
								selected.id,
								clipDipSec(selected) || 0.5,
								selected.dipTo === 'white' ? 'black' : 'white'
							)}
						aria-pressed={selected.dipTo === 'white'}
						aria-label="Dip to white"
						title="Dip to white instead of black"
						class="rounded px-1.5 py-0.5 text-[10px] font-bold transition {selected.dipTo ===
						'white'
							? 'bg-white text-black'
							: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:bg-violet-500/10'}"
					>
						White
					</button>
				</div>
			{/if}
			<!-- Cross-dissolve: the previous clip's tail keeps playing underneath.
		     Like the dip it overlaps picture, so the export length never moves. -->
			{#if onDissolve}
				<div class="mt-1.5 flex items-center gap-1">
					<span
						class="flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
						title="Cross-dissolve from the previous clip"
					>
						<Icon name="i-lucide-shuffle" class="size-3" /> Dissolve
					</span>
					{#each DISSOLVE_STEPS as step (step)}
						<button
							type="button"
							onclick={() => onDissolve?.(selected.id, step)}
							aria-pressed={clipDissolveSec(selected) === step}
							aria-label={step === 0 ? 'No dissolve' : `Dissolve ${step} seconds`}
							class="rounded px-1.5 py-0.5 text-[10px] font-bold transition {clipDissolveSec(
								selected
							) === step
								? 'bg-violet-500 text-white'
								: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:bg-violet-500/10'}"
						>
							{step === 0 ? 'Off' : `${step}s`}
						</button>
					{/each}
				</div>
			{/if}
		{/if}
	{/if}
</div>
