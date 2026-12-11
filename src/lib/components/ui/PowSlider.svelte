<script lang="ts">
	import { powEstimateLabel, powTierFor } from '$lib/stores/pow-prefs.svelte';
	import { cn } from '$lib/utils/cn';

	/**
	 * Effort rail for NIP-13 difficulty: a thick filled track, a real thumb you
	 * can see and grab, sparse ruler ticks and a live value bubble. The native
	 * `<input type="range">` is still the input layer (so click, drag, touch and
	 * keyboard all work), but it is no longer invisible-on-top-of-decoration:
	 * the painted thumb tracks the same geometry, so dragging feels direct and
	 * the control reads as a slider at a glance.
	 *
	 * `sm` is the comment-bar size, `md` the composer panel size. Values are
	 * always whole bits; the decision about which bits mean what lives in
	 * `pow-prefs`, never here.
	 */
	let {
		bits = $bindable(0),
		max = 30,
		min = 0,
		size = 'md',
		disabled = false,
		/** Floating value bubble while dragging/hovering (off in tight pills). */
		bubble = true,
		label = 'Proof of Work effort',
		class: cls
	}: {
		bits?: number;
		max?: number;
		min?: number;
		size?: 'sm' | 'md';
		disabled?: boolean;
		bubble?: boolean;
		label?: string;
		class?: string;
	} = $props();

	/** True while the user is dragging or has keyboard focus — shows the bubble. */
	let active = $state(false);

	const span = $derived(Math.max(1, max - min));
	const value = $derived(Math.min(max, Math.max(min, Math.round(bits))));
	const frac = $derived((value - min) / span);
	const tier = $derived(powTierFor(value));
	const estimate = $derived(value === 0 ? 'instant' : powEstimateLabel(value));
	const valueText = $derived(
		value === 0
			? 'Off — publishes instantly'
			: `${value} bits, ${tier?.label ?? 'custom'}, ${estimate}`
	);

	/** Sparse ruler marks every 5 bits: orientation without a barcode. The
	 * Shielded threshold (20) gets a stronger mark. */
	const marks = $derived(
		Array.from({ length: Math.floor(max / 5) }, (_, i) => (i + 1) * 5)
			.filter((mark) => mark > min && mark < max)
			.map((mark) => ({
				mark,
				strong: mark === 20,
				left: `${((mark - min) / span) * 100}%`
			}))
	);

	function onInput(event: Event) {
		if (disabled) return;
		const next = Number((event.currentTarget as HTMLInputElement).value);
		if (Number.isFinite(next)) bits = Math.min(max, Math.max(min, next));
		active = true;
	}
</script>

<div
	class={cn('pow-rail', size === 'sm' && 'is-sm', disabled && 'is-disabled', cls)}
	style="--pow-frac:{frac}"
>
	<div class="pow-rail-body">
		<span class="pow-rail-track" aria-hidden="true"></span>
		<!-- Ticks paint under the fill, so they read as "thresholds ahead". -->
		{#each marks as mark (mark.mark)}
			<span
				class="pow-rail-tick{mark.strong ? ' is-strong' : ''}"
				style="left:{mark.left}"
				aria-hidden="true"
			></span>
		{/each}
		<span class="pow-rail-fill" aria-hidden="true"></span>
		<span class="pow-rail-thumb" aria-hidden="true"></span>
		{#if bubble && active && !disabled}
			<span class="pow-rail-bubble" aria-hidden="true">
				{value} bits · {estimate}
			</span>
		{/if}
	</div>
	<input
		type="range"
		{min}
		{max}
		step="1"
		{disabled}
		{value}
		class="pow-rail-input"
		aria-label={label}
		aria-valuetext={valueText}
		oninput={onInput}
		onpointerdown={() => (active = true)}
		onpointerup={() => (active = false)}
		onpointercancel={() => (active = false)}
		onfocus={() => (active = true)}
		onblur={() => (active = false)}
	/>
</div>
