<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import GifPicker, { type GifChoice } from '$lib/components/feed/GifPicker.svelte';
	import { MAX_IMAGE_OVERLAYS, type MemeImageOverlay } from '$lib/meme/image-overlay';
	import { formatDuration } from '$lib/utils/format';

	/**
	 * MemeImageLayerTools — add an image layer to the stage: local file, https
	 * URL, a frame grabbed from the video, or the GIF/sticker library.
	 *
	 * `inline` renders the tools straight into the studio tool panel (no
	 * popover) and embeds the GIF library instead of nesting another popover.
	 */
	let {
		id,
		inline = false,
		layers,
		showUrlForm = $bindable(false),
		url = $bindable(''),
		mediaKind,
		timelineActive,
		stageSeconds,
		loading,
		urlBusy,
		onBrowse,
		onInsertFrame,
		onAddUrl,
		onAddGif
	}: {
		id: string;
		inline?: boolean;
		layers: MemeImageOverlay[];
		showUrlForm: boolean;
		url: string;
		mediaKind: 'image' | 'video' | null;
		timelineActive: boolean;
		stageSeconds: number;
		loading: boolean;
		urlBusy: boolean;
		onBrowse: () => void;
		onInsertFrame: () => void;
		onAddUrl: () => void;
		onAddGif: (gif: GifChoice, atMs?: number) => void;
	} = $props();

	const slotsLeft = $derived(Math.max(1, MAX_IMAGE_OVERLAYS - layers.length));
</script>

{#snippet body()}
	<div class={inline ? 'flex flex-col gap-2.5' : 'w-auto max-w-[100vw] p-2'}>
		<div class="flex items-center gap-1.5">
			<button
				type="button"
				onclick={onBrowse}
				disabled={loading}
				class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-warm-500/12 px-2.5 text-[12px] font-bold text-[var(--brand-text)] transition hover:bg-warm-500/20 disabled:opacity-50"
			>
				<Icon name="i-lucide-upload" class="size-3.5" />
				Upload
			</button>
			<button
				type="button"
				onclick={(e) => {
					// keep the popover open — the global click-close would eat it
					e.stopPropagation();
					showUrlForm = !showUrlForm;
				}}
				disabled={loading}
				aria-pressed={showUrlForm}
				class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[12px] font-bold transition disabled:opacity-50 {showUrlForm
					? 'bg-warm-500/20 text-[var(--brand-text)]'
					: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:text-[var(--ui-text)]'}"
			>
				<Icon name="i-lucide-link" class="size-3.5" />
				URL
			</button>
		</div>
		<!-- Insert another source from the stage itself: grab the current video
		     frame at the playhead and drop it in as a movable layer. -->
		{#if mediaKind === 'video'}
			<button
				type="button"
				onclick={() => void onInsertFrame()}
				disabled={loading}
				title="Grab the frame at the playhead and add it as a movable image layer"
				class="flex w-full items-center justify-center gap-1.5 rounded-xl bg-warm-500/10 px-2.5 py-2 text-[11.5px] font-bold text-[var(--brand-text)] transition hover:bg-warm-500/20 disabled:opacity-50"
			>
				<Icon
					name={loading ? 'i-lucide-loader-circle' : 'i-lucide-image-up'}
					class="size-3.5 {loading ? 'animate-spin' : ''}"
				/>
				Frame from video @ {formatDuration(stageSeconds)}
			</button>
		{/if}
		{#if showUrlForm}
			<!-- keydown-Enter (not a <form> submit) — popover panels unmount
			     on the global click-close before deferred submits fire. -->
			<div class="flex items-center gap-1">
				<input
					type="url"
					inputmode="url"
					bind:value={url}
					placeholder="https://…/sticker.png"
					class="h-9 min-w-0 flex-1 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[12px] outline-none placeholder:text-[var(--ui-text-muted)] focus:border-warm-500"
					disabled={urlBusy}
					onclick={(event) => event.stopPropagation()}
					onkeydown={(e) => {
						e.stopPropagation();
						if (e.key === 'Enter') {
							e.preventDefault();
							void onAddUrl();
						}
					}}
				/>
				<button
					type="button"
					class="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--brand-fill)] px-3 text-[12px] font-bold text-white transition hover:brightness-110 disabled:opacity-50"
					disabled={urlBusy || !url.trim()}
					onclick={() => void onAddUrl()}
				>
					<Icon
						name={urlBusy ? 'i-lucide-loader-circle' : 'i-lucide-plus'}
						class="size-3.5 {urlBusy ? 'animate-spin' : ''}"
					/>
					Add
				</button>
			</div>
		{/if}
		<p class="flex items-start gap-1.5 text-[11px] leading-snug text-[var(--ui-text-muted)]">
			<Icon name="i-lucide-sticker" class="mt-0.5 size-3 shrink-0" />
			<span
				>PNG, GIF, WebP, SVG — each pick lands as a layer. {slotsLeft} slot{slotsLeft === 1
					? ''
					: 's'} left.</span
			>
		</p>
		<!-- Multi-select for mass production: tap several stickers, confirm
		     once — each lands as a layer with a 2s window at the playhead,
		     staggered 250ms apart. Opens as a popover so the library keeps its
		     full width instead of squeezing into the narrow tool rail. -->
		<Popover
			id={`${id}-library`}
			float
			placement="top-start"
			width="auto"
			label="GIF & sticker library"
			triggerClass="flex h-10 w-full items-center gap-2 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-3 text-[12px] font-bold text-[var(--ui-text)] transition hover:border-warm-500/40"
			triggerActiveClass="border-warm-500/50 text-[var(--brand-text)]"
		>
			{#snippet trigger()}
				<Icon name="iconoven:gif" class="size-4 text-warm-500" />
				<span class="flex-1 text-left">GIF &amp; sticker library</span>
				<Icon name="i-lucide-chevron-right" class="size-3.5 text-[var(--ui-text-muted)]" />
			{/snippet}
			<GifPicker
				variant="popover"
				multiple
				max={slotsLeft}
				onpick={(g) => void onAddGif(g)}
				onbrowse={onBrowse}
				onpickmany={(gifs) => {
					const base = Math.round(stageSeconds * 1000);
					for (let i = 0; i < gifs.length; i++) {
						void onAddGif(gifs[i]!, timelineActive ? base + i * 250 : undefined);
					}
				}}
			/>
		</Popover>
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
		label="Add an image layer"
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-image-plus" class="size-3.5" />
			Image
			{#if loading}
				<Icon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
			{/if}
		{/snippet}
		{@render body()}
	</Popover>
{/if}
