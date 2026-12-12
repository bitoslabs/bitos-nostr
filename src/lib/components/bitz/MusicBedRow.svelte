<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import { soundLibrary } from '$lib/stores/meme-sounds.svelte';
	import { BED_FADE_SEC, DEFAULT_BED_GAIN } from '$lib/meme/music-bed';

	/**
	 * MusicBedRow — picks ONE saved sound to loop under the whole export.
	 * Shared by the desktop sound dialog and the mobile Sounds sheet so the
	 * control reads the same in both (and only exists once).
	 */
	let {
		soundId = null,
		gain = DEFAULT_BED_GAIN,
		loop = true,
		onChange
	}: {
		soundId?: string | null;
		gain?: number;
		loop?: boolean;
		onChange: (patch: { soundId?: string | null; gain?: number; loop?: boolean }) => void;
	} = $props();

	const sounds = $derived(soundLibrary.list);
	const active = $derived(sounds.find((sound) => sound.id === soundId) ?? null);
	const percent = $derived(Math.round(gain * 100));
</script>

<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] p-2.5">
	<div class="flex items-center justify-between gap-2">
		<p
			class="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[var(--ui-text-muted)] uppercase"
		>
			<Icon name="i-lucide-music-4" class="size-3.5" />
			Music bed
		</p>
		{#if soundId}
			<button
				type="button"
				onclick={() => onChange({ soundId: null })}
				class="rounded-full bg-[var(--ui-bg-accented)] px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
			>
				Clear
			</button>
		{/if}
	</div>

	{#if !sounds.length}
		<p class="mt-1.5 text-[10.5px] leading-relaxed text-[var(--ui-text-muted)]">
			Import a sound (or record one) first — the bed plays from your sounds.
		</p>
	{:else}
		<label class="mt-1.5 flex items-center gap-2">
			<span class="shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)]">Sound</span>
			<select
				value={soundId ?? ''}
				onchange={(e) => onChange({ soundId: e.currentTarget.value || null })}
				aria-label="Music bed sound"
				class="h-8 min-w-0 flex-1 rounded-lg bg-[var(--ui-bg)] px-2 text-[11.5px] font-semibold text-[var(--ui-text)] outline-none"
			>
				<option value="">None</option>
				{#each sounds as sound (sound.id)}
					<option value={sound.id}>{sound.label}</option>
				{/each}
			</select>
		</label>

		{#if active}
			<label class="mt-1.5 flex items-center gap-2">
				<span class="w-10 shrink-0 text-[10px] font-bold text-[var(--ui-text-muted)]">Level</span>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					value={gain}
					oninput={(e) => onChange({ gain: Number(e.currentTarget.value) })}
					aria-label="Music bed level"
					aria-valuetext={`${percent}%`}
					class="h-1.5 min-w-0 flex-1 accent-[var(--color-warm-500)]"
				/>
				<span
					class="w-8 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
				>
					{percent}%
				</span>
			</label>
			<div class="mt-1.5 flex items-center justify-between gap-2">
				<span class="text-[10px] font-bold text-[var(--ui-text-muted)]">
					Loop to fill the export
				</span>
				<button
					type="button"
					role="switch"
					aria-checked={loop}
					aria-label="Loop the music bed"
					onclick={() => onChange({ loop: !loop })}
					class="inline-flex h-5 w-9 items-center rounded-full px-0.5 transition {loop
						? 'justify-end bg-warm-500'
						: 'justify-start bg-[var(--ui-bg-accented)]'}"
				>
					<span
						class="size-4 rounded-full shadow-sm {loop
							? 'bg-white'
							: 'bg-[var(--ui-bg-elevated)] ring-1 ring-[var(--ui-border-accented)]'}"
					></span>
				</button>
			</div>
			<p class="mt-1 text-[10px] leading-relaxed text-[var(--ui-text-muted)]">
				{active.durationSec.toFixed(1)}s clip · fades {BED_FADE_SEC}s in and out · mixed under the
				cue sounds.
			</p>
		{/if}
	{/if}
</div>
