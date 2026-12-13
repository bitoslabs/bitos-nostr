<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import CueTrimWaveform from './CueTrimWaveform.svelte';
	import type { MemeSfxCue } from '$lib/meme/schema';
	import { formatDuration } from '$lib/utils/format';

	let {
		cues,
		busy,
		timelineActive,
		labelFor,
		iconFor,
		onSeek,
		onPreview,
		onStopPreview,
		onRemove,
		selectedCueId = null,
		onSelectCue,
		onPatchCueTrim,
		naturalSecFor
	}: {
		cues: MemeSfxCue[];
		busy: boolean;
		timelineActive: boolean;
		labelFor: (cue: MemeSfxCue) => string;
		iconFor: (cue: MemeSfxCue) => string;
		onSeek: (seconds: number) => void;
		onPreview: (cue: MemeSfxCue) => void;
		onStopPreview: () => void;
		onRemove: (id: string) => void;
		/** Selected cue (waveform editor follows the selection). */
		selectedCueId?: string | null;
		onSelectCue: (id: string) => void;
		onPatchCueTrim: (
			id: string,
			trim: { offsetMs: number | null; durationMs: number | null }
		) => void;
		/** Untrimmed length of a cue's sound (synth recipe or library file). */
		naturalSecFor: (cue: MemeSfxCue) => number;
	} = $props();

	let playingCueId = $state<string | null>(null);
	let stopTimer: ReturnType<typeof setTimeout> | null = null;

	function stop(): void {
		if (stopTimer) clearTimeout(stopTimer);
		stopTimer = null;
		playingCueId = null;
		onStopPreview();
	}

	function preview(cue: MemeSfxCue): void {
		if (playingCueId === cue.id) {
			stop();
			return;
		}
		if (stopTimer) clearTimeout(stopTimer);
		playingCueId = cue.id;
		onPreview(cue);
		// The play/stop state needs to settle even when the browser ends a short
		// WebAudio source without emitting an event to this display component.
		stopTimer = setTimeout(() => {
			if (playingCueId === cue.id) playingCueId = null;
		}, 30_000);
	}
</script>

{#if cues.length}
	<ul class="mt-2 flex flex-col gap-1">
		{#each cues as cue (cue.id)}
			{@const isSelected = selectedCueId === cue.id}
			<li
				class="rounded-lg bg-[var(--ui-bg)] px-2.5 py-1.5 text-[12px] transition {isSelected
					? 'ring-1 ring-warm-500/50'
					: ''}"
			>
				<div class="flex items-center justify-between gap-2">
					<button
						type="button"
						onclick={() => onSelectCue(cue.id)}
						aria-pressed={isSelected}
						title="Select to trim its waveform"
						class="flex min-w-0 flex-1 items-center gap-1.5 text-left font-semibold"
					>
						<Icon name={iconFor(cue)} class="size-3.5 shrink-0 text-warm-500" />
						<span class="truncate">{labelFor(cue)}</span>
						{#if cue.durationMs}
							<span
								class="shrink-0 rounded-full bg-warm-500/15 px-1 font-mono text-[9px] font-bold text-[var(--brand-text)]"
							>
								{(cue.durationMs / 1000).toFixed(2)}s
							</span>
						{/if}
					</button>
					<span class="flex shrink-0 items-center gap-1">
						<button
							type="button"
							disabled={busy || !timelineActive}
							title="Jump the playhead to this cue"
							onclick={() => onSeek(cue.atMs / 1000)}
							class="rounded-full bg-[var(--ui-bg-muted)] px-1.5 py-px font-mono text-[10.5px] font-bold text-[var(--ui-text-muted)] tabular-nums transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40"
						>
							@ {formatDuration(cue.atMs / 1000)}
						</button>
						<button
							type="button"
							class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
							aria-label={`Preview ${labelFor(cue)}`}
							onclick={() => preview(cue)}
						>
							<Icon
								name={playingCueId === cue.id ? 'i-lucide-square' : 'i-lucide-play'}
								class="size-3.5"
							/>
						</button>
						<button
							type="button"
							class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--tone-error-text)]"
							aria-label={`Remove ${labelFor(cue)}`}
							onclick={() => onRemove(cue.id)}
						>
							<Icon name="i-lucide-x" class="size-3.5" />
						</button>
					</span>
				</div>
				{#if isSelected}
					<div class="mt-1.5">
						<CueTrimWaveform
							{cue}
							naturalSec={naturalSecFor(cue)}
							{busy}
							onTrim={(trim) => onPatchCueTrim(cue.id, trim)}
						/>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p
		class="mt-1.5 text-[11px] text-[var(--ui-text-muted)]"
		title="Cue a sound at the playhead — it gets mixed into the export. All synthesized, no licensing headaches."
	>
		No cues yet — tap “Cue @” or press 1–9.
	</p>
{/if}
