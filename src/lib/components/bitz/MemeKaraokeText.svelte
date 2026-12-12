<script lang="ts">
	import type { MemeTextOverlay } from '$lib/meme/schema';
	import {
		DEFAULT_KARAOKE_COLOR,
		karaokeLitCount,
		karaokePlan,
		karaokeSegments
	} from '$lib/meme/karaoke';

	/**
	 * KaraokeText — the DOM twin of `paintOverlay`'s per-word fill. Words are
	 * wrapped in spans so the sung ones can take the highlight colour while the
	 * text, spacing and wrapping stay exactly what the caption already had.
	 * `atMs` undefined (still export, no clock) means nothing is sung yet.
	 */
	let { overlay, text, atMs }: { overlay: MemeTextOverlay; text: string; atMs?: number } = $props();

	const lit = $derived.by(() =>
		atMs === undefined
			? 0
			: karaokeLitCount(karaokePlan(text, overlay.startMs, overlay.endMs), atMs)
	);
	const highlight = $derived(overlay.karaokeColor ?? DEFAULT_KARAOKE_COLOR);
</script>

{#each karaokeSegments(text) as segment, i (i)}
	{#if segment.wordIndex === null}{segment.text}{:else}<span
			style="color:{segment.wordIndex < lit ? highlight : overlay.color}">{segment.text}</span
		>{/if}
{/each}
