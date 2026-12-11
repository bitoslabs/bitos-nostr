<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import { MEME_LOOKS, memeLookOf, type MemeLookId } from '$lib/meme/look';

	/**
	 * MemeLookPicker — one-tap color-grade presets for the BASE media.
	 * Preview = CSS filter, export = ctx.filter (same syntax) — WYSIWYG by
	 * construction. Pure controls: the parent owns `lookId` via onPick.
	 * (Extracted from MemeStudio's tool rail — SRP split.)
	 *
	 * `inline` renders the chips straight into the studio tool panel.
	 */
	let {
		id,
		lookId,
		onPick,
		inline = false,
		float = true
	}: {
		id: string;
		lookId: string;
		onPick: (id: MemeLookId) => void;
		inline?: boolean;
		float?: boolean;
	} = $props();

	const current = $derived(MEME_LOOKS.find((look) => look.id === lookId) ?? null);
</script>

{#snippet body()}
	<div class={inline ? 'flex flex-col gap-2.5' : 'flex w-56 max-w-[80vw] flex-wrap gap-1 p-1.5'}>
		{#if inline}
			<div class="grid grid-cols-2 gap-1.5">
				{#each MEME_LOOKS as look (look.id)}
					<button
						type="button"
						onclick={() => onPick(memeLookOf(look.id))}
						aria-pressed={lookId === look.id}
						class="flex h-8 items-center justify-center rounded-lg border text-[11.5px] font-bold transition {lookId ===
						look.id
							? 'border-warm-500 bg-warm-500/15 text-warm-600'
							: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:border-warm-500/40 hover:text-[var(--ui-text)]'}"
					>
						{look.label}
					</button>
				{/each}
			</div>
			<p class="text-[11px] leading-snug text-[var(--ui-text-dimmed)]">
				{current && current.id !== 'none'
					? `${current.label} is applied to the base media — export bakes it in.`
					: 'Looks grade the base media — captions and stickers stay untouched.'}
			</p>
		{:else}
			{#each MEME_LOOKS as look (look.id)}
				<button
					type="button"
					onclick={() => onPick(memeLookOf(look.id))}
					aria-pressed={lookId === look.id}
					class="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold transition {lookId ===
					look.id
						? 'bg-warm-500 text-white'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
				>
					{look.label}
				</button>
			{/each}
		{/if}
	</div>
{/snippet}

{#if inline}
	{@render body()}
{:else}
	<Popover
		{id}
		{float}
		placement="top-start"
		width="auto"
		label="Pick a look"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-warm-600"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-sparkles" class="size-3.5" />
			Look
			{#if current && current.id !== 'none'}
				<span class="rounded-full bg-warm-500/20 px-1.5 text-[10px] font-extrabold text-warm-600">
					{current.label}
				</span>
			{/if}
		{/snippet}
		{@render body()}
	</Popover>
{/if}
