<script lang="ts">
	import Popover from '$lib/components/ui/Popover.svelte';
	import { BUDDY_FIGURES, type BuddyFigure } from '$lib/meme/bitz-buddy';
	import { BITZVERSE_PROPS } from '$lib/meme/bitzverse';

	/**
	 * MemeBuddyPicker — Bitz Buddy sticker drop (tp-bitcoin.md §16–17):
	 * the BitOS mascot as image layers. Each figure is a bundled SVG that
	 * rides the existing layer pipeline (movable/resizable/timed/remix-
	 * wired) — tap a face, it lands at the playhead. Pure controls: the
	 * parent owns layers via onAdd, exactly like the sticker picker.
	 *
	 * `inline` renders the grid straight into the studio tool panel.
	 */
	let {
		id,
		inline = false,
		busy = false,
		layerCount,
		onAdd
	}: {
		id: string;
		inline?: boolean;
		busy?: boolean;
		/** Live image-layer count (cap feedback, badge context). */
		layerCount: number;
		onAdd: (figure: BuddyFigure, atMs: number | undefined) => void;
	} = $props();
</script>

{#snippet body()}
	<div class={inline ? 'flex flex-col gap-2' : 'w-64 max-w-[80vw] p-2'}>
		<p class="text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase">
			Bitz Buddy — drop a reaction
		</p>
		<div class="grid {inline ? 'grid-cols-3' : 'grid-cols-4'} gap-1.5">
			{#each BUDDY_FIGURES as figure (figure.id)}
				<button
					type="button"
					disabled={busy}
					onclick={() => onAdd(figure, undefined)}
					class="flex min-w-0 flex-col items-center gap-1 rounded-xl bg-[var(--ui-bg-muted)] p-1.5 transition hover:bg-warm-500/15 disabled:opacity-30"
					title={`${figure.label} — add as image layer`}
				>
					<img
						src={figure.src}
						alt={figure.label}
						width="48"
						height="48"
						decoding="async"
						class="size-11"
					/>
					<span
						class="w-full text-center text-[10px] leading-tight font-bold break-words text-[var(--ui-text-muted)]"
					>
						{figure.label}
					</span>
				</button>
			{/each}
		</div>
		<!-- Bitzverse (§14): scene props — cloud, sats, portals, monsters. -->
		<p class="mt-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase">
			Bitzverse — set the scene
		</p>
		<div class="grid {inline ? 'grid-cols-3' : 'max-h-40 grid-cols-4 overflow-y-auto'} gap-1.5">
			{#each BITZVERSE_PROPS as prop (prop.id)}
				<button
					type="button"
					disabled={busy}
					onclick={() => onAdd(prop, undefined)}
					class="flex min-w-0 flex-col items-center gap-1 rounded-xl bg-[var(--ui-bg-muted)] p-1.5 transition hover:bg-warm-500/15 disabled:opacity-30"
					title={`${prop.label} — add as image layer`}
				>
					<img
						src={prop.src}
						alt={prop.label}
						width="48"
						height="48"
						decoding="async"
						class="size-11"
					/>
					<span
						class="w-full text-center text-[10px] leading-tight font-bold break-words text-[var(--ui-text-muted)]"
					>
						{prop.label}
					</span>
				</button>
			{/each}
		</div>
		<p class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
			{layerCount}/6 layers — buddy figures move, resize and time like any sticker.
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
		label="Bitz Buddy"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<span class="text-[13px] leading-none">🪙</span>
			Buddy
		{/snippet}
		{@render body()}
	</Popover>
{/if}
