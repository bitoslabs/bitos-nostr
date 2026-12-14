<script lang="ts">
	/**
	 * Test fixture for Popover.svelte.test.ts — NOT used by the app.
	 *
	 * Exists so a floated popover's child button carries a real Svelte `onclick`
	 * (the delegated path that broke when the panel was portaled to <body>).
	 */
	import Popover from './Popover.svelte';

	let {
		onPick,
		keepOpen = false
	}: {
		onPick: () => void;
		keepOpen?: boolean;
	} = $props();
</script>

<div data-fixture-root>
	<Popover id="fixture-popover" label="Fixture" float keepOpenOnContentClick={keepOpen}>
		{#snippet trigger()}<span>Open</span>{/snippet}
		<button type="button" onclick={onPick}>Pick</button>
	</Popover>
</div>
