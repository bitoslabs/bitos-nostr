<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import { MEME_LOOKS } from '$lib/meme/look';
	import { LAYER_MOTIONS, layerMotionOf } from '$lib/meme/layer-motion';
	import { MAX_IMAGE_SIZE, MIN_IMAGE_SIZE, type MemeImageOverlay } from '$lib/meme/image-overlay';

	/**
	 * MemeLayerEditor — the inspector card for the SELECTED image layer:
	 * explicit resize (size slider + fine steps) and per-layer effects
	 * (opacity, rotation, mirror flips, color look). Pure controls — the
	 * parent owns the layer state; patches flow back through `onPatch`.
	 * The stage and the canvas renderer mirror every field, so what this
	 * card shows is what exports.
	 */
	let {
		layer,
		index,
		renderSrc,
		busy = false,
		canArrange = true,
		canRemoveBg = true,
		erasing = false,
		onToggleBg,
		onErase,
		onPatch,
		onDuplicate,
		onOpenCrop,
		onArrange
	}: {
		layer: MemeImageOverlay;
		/** 1-based display number of this layer. */
		index: number;
		/** Same-origin blob URL when bytes are held (CORS-free preview). */
		renderSrc: string | null;
		busy?: boolean;
		/** z-order buttons are hidden on single-layer stages. */
		canArrange?: boolean;
		/** Animated sources would freeze on frame 1 — hide the cut-out tool. */
		canRemoveBg?: boolean;
		/** The stage is in erase mode for this layer right now. */
		erasing?: boolean;
		/** Parent samples the image's real border color before enabling. */
		onToggleBg?: () => void;
		/** Enter the stage eraser brush (works with or without a cut-out). */
		onErase?: () => void;
		onPatch: (id: string, patch: Partial<MemeImageOverlay>) => void;
		onDuplicate: (id: string) => void;
		/** Open the source-crop editor for this layer. */
		onOpenCrop: (id: string) => void;
		/** z-order: front/back/to-front/to-back — later slots paint on top. */
		onArrange: (id: string, to: 'front' | 'back' | 'up' | 'down') => void;
	} = $props();

	const sizePct = $derived(Math.round(layer.size * 100));
	const opacityPct = $derived(Math.round((layer.opacity ?? 1) * 100));

	function setSize(pct: number) {
		onPatch(layer.id, {
			size: Math.min(MAX_IMAGE_SIZE, Math.max(MIN_IMAGE_SIZE, pct / 100))
		});
	}

	const bgTolerance = $derived(layer.bg?.tolerance ?? 24);

	function toggleBg(): void {
		if (busy || !canRemoveBg) return;
		if (layer.bg) {
			onPatch(layer.id, { bg: undefined });
			return;
		}
		if (onToggleBg) {
			onToggleBg();
			return;
		}
		onPatch(layer.id, { bg: { color: '#ffffff', tolerance: 24 } });
	}

	function patchBgTolerance(value: number): void {
		if (!layer.bg) return;
		onPatch(layer.id, { bg: { ...layer.bg, tolerance: Math.round(value) } });
	}

	function patchBgColor(color: string): void {
		if (!layer.bg) return;
		onPatch(layer.id, { bg: { ...layer.bg, color } });
	}

	function nudgeRotate(delta: number) {
		const next = (((layer.rotate ?? 0) + delta + 540) % 360) - 180;
		onPatch(layer.id, { rotate: next === 0 ? undefined : next });
	}
</script>

<div
	class="rounded-xl border border-warm-500/40 bg-warm-500/[0.05] px-3.5 py-3"
	aria-label={`Image layer ${index} editor`}
>
	<div class="flex items-center justify-between gap-2">
		<p
			class="flex min-w-0 items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
		>
			<Icon name="i-lucide-layers" class="size-3.5 shrink-0" />
			Layer {index}
		</p>
		<div class="flex items-center gap-1">
			<button
				type="button"
				disabled={busy}
				onclick={() => onOpenCrop(layer.id)}
				aria-label={`Crop layer ${index} image`}
				title={layer.crop ? 'Edit the image crop' : 'Crop this image'}
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40 {layer.crop
					? 'text-[var(--brand-text)]'
					: ''}"
			>
				<Icon name="i-lucide-crop" class="size-3.5" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onDuplicate(layer.id)}
				aria-label={`Duplicate layer ${index}`}
				title="Duplicate this image layer"
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-copy" class="size-3.5" />
			</button>
			<!-- Mirror flips — instant, reversible, wire-cheap. -->
			<button
				type="button"
				disabled={busy}
				onclick={() => onPatch(layer.id, { flipH: layer.flipH ? undefined : true })}
				aria-pressed={layer.flipH === true}
				title="Flip horizontally"
				class="grid size-6 place-items-center rounded-full transition {layer.flipH
					? 'bg-warm-500/15 text-[var(--brand-text)]'
					: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
			>
				<Icon name="i-lucide-flip-horizontal-2" class="size-3.5" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onPatch(layer.id, { flipV: layer.flipV ? undefined : true })}
				aria-pressed={layer.flipV === true}
				title="Flip vertically"
				class="grid size-6 place-items-center rounded-full transition {layer.flipV
					? 'bg-warm-500/15 text-[var(--brand-text)]'
					: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
			>
				<Icon name="i-lucide-flip-vertical-2" class="size-3.5" />
			</button>
			<!-- Remove lives on the layer ROW in MemeImageLayersCard — one
			     delete button per layer, not two. -->
		</div>
	</div>

	<!-- Background cut-out: flood-fills the border-connected color away.
	     Stored as a hint, so the original image stays untouched and the
	     cut-out is re-derived on load/remix (wire `b` field). -->
	{#if canRemoveBg}
		<div class="mt-2 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] p-2">
			<div class="flex items-center gap-1.5">
				<Icon name="i-lucide-wand-2" class="size-3.5 shrink-0 text-warm-500" />
				<button
					type="button"
					disabled={busy}
					onclick={toggleBg}
					aria-pressed={!!layer.bg}
					class="flex h-6 items-center rounded-full px-2 text-[10.5px] font-bold transition disabled:opacity-40 {layer.bg
						? 'bg-[var(--brand-fill)] text-white'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:text-[var(--ui-text)]'}"
				>
					{layer.bg ? 'Background removed' : 'Remove background'}
				</button>
				{#if layer.bg}
					<label
						class="ml-auto flex items-center gap-1 text-[10px] font-bold text-[var(--ui-text-muted)]"
						title="The color to erode from the edges"
					>
						<input
							type="color"
							value={layer.bg.color}
							oninput={(event) => patchBgColor(event.currentTarget.value)}
							aria-label="Background color"
							class="size-5 cursor-pointer rounded border-0 bg-transparent p-0"
						/>
					</label>
				{/if}
			</div>
			{#if layer.bg}
				<label class="mt-1.5 flex items-center gap-2">
					<span class="text-[9.5px] font-bold text-[var(--ui-text-muted)] uppercase">Tolerance</span
					>
					<input
						type="range"
						min="0"
						max="80"
						step="1"
						value={bgTolerance}
						aria-label="Background removal tolerance"
						oninput={(event) => patchBgTolerance(Number(event.currentTarget.value))}
						class="min-w-0 flex-1 accent-warm-500"
					/>
					<span class="w-6 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)]">
						{bgTolerance}
					</span>
				</label>
			{/if}
			<!-- Eraser brush: rub out what the color fill could not reach (or any
			     part of a plain image). Strokes stay local to drafts; remix
			     re-derives the cut-out without the brush mask. -->
			<div class="mt-1.5 flex items-center gap-1.5">
				<button
					type="button"
					disabled={busy}
					onclick={() => onErase?.()}
					aria-pressed={erasing}
					title="Paint on the image to rub parts of it away"
					class="flex h-6 items-center gap-1 rounded-full px-2 text-[10.5px] font-bold transition disabled:opacity-40 {erasing
						? 'bg-[var(--brand-fill)] text-white'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:text-[var(--ui-text)]'}"
				>
					<Icon name="i-lucide-eraser" class="size-3" />
					{erasing ? 'Erasing…' : 'Erase brush'}
				</button>
				{#if layer.erase?.length}
					<span class="ml-auto text-[9.5px] text-[var(--ui-text-muted)]">
						{layer.erase.length} stroke{layer.erase.length === 1 ? '' : 's'} erased
					</span>
				{/if}
			</div>
		</div>
	{/if}

	<!-- z-order (user ask 2026-08-26 "move up to front, send to back"):
	     later array slots paint on top (paintImageOverlays paints in array
	     order) — front = last slot, back = first slot. -->
	{#if canArrange}
		<div class="mt-2 flex items-center gap-1">
			<span class="mr-0.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]">Order</span>
			<button
				type="button"
				disabled={busy}
				onclick={() => onArrange(layer.id, 'front')}
				title="Bring to front — paints above every other layer"
				class="flex h-6 items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2 text-[10px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-arrow-up-to-line" class="size-3" />
				Front
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onArrange(layer.id, 'up')}
				title="Bring forward one layer"
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-chevron-up" class="size-3.5" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onArrange(layer.id, 'down')}
				title="Send backward one layer"
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-chevron-down" class="size-3.5" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onArrange(layer.id, 'back')}
				title="Send to back — paints behind every other layer"
				class="flex h-6 items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2 text-[10px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-arrow-down-to-line" class="size-3" />
				Back
			</button>
		</div>
	{/if}

	<div class="mt-1.5 flex items-center gap-2.5">
		<span class="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-black/40">
			{#if renderSrc}
				<img src={renderSrc} alt="" class="max-h-full max-w-full" />
			{:else}
				<Icon name="i-lucide-image" class="size-4 text-white/60" />
			{/if}
		</span>

		<!-- Resize: slider + fine steps (the corner handle stays for direct
		     manipulation — this is the precise, accessible path). -->
		<label
			class="flex min-w-0 flex-1 items-center gap-2 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
		>
			Size
			<input
				type="range"
				min={Math.round(MIN_IMAGE_SIZE * 100)}
				max={Math.round(MAX_IMAGE_SIZE * 100)}
				step="1"
				value={sizePct}
				disabled={busy}
				oninput={(e) => setSize(Number((e.currentTarget as HTMLInputElement).value))}
				aria-label="Layer size percent of stage height"
				class="h-1.5 min-w-0 flex-1 accent-warm-500"
			/>
			<span class="w-9 shrink-0 text-right font-mono tabular-nums">{sizePct}%</span>
		</label>
		<div class="flex shrink-0 items-center gap-0.5">
			<button
				type="button"
				disabled={busy}
				onclick={() => setSize(sizePct - 5)}
				aria-label="Shrink layer 5 percent"
				class="grid size-5 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-minus" class="size-3" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => setSize(sizePct + 5)}
				aria-label="Grow layer 5 percent"
				class="grid size-5 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-plus" class="size-3" />
			</button>
		</div>
	</div>

	<!-- Opacity -->
	<label
		class="mt-2 flex min-w-0 items-center gap-2 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
	>
		Opacity
		<input
			type="range"
			min="10"
			max="100"
			step="5"
			value={opacityPct}
			disabled={busy}
			oninput={(e) => {
				const pct = Number((e.currentTarget as HTMLInputElement).value);
				onPatch(layer.id, { opacity: pct >= 100 ? undefined : pct / 100 });
			}}
			aria-label="Layer opacity percent"
			class="h-1.5 min-w-0 flex-1 accent-warm-500"
		/>
		<span class="w-9 shrink-0 text-right font-mono tabular-nums">{opacityPct}%</span>
	</label>

	<!-- Rotation: 90° steps + free angle slider -->
	<div class="mt-2 flex items-center gap-2">
		<span class="text-[10.5px] font-bold text-[var(--ui-text-muted)]">Rotate</span>
		<div class="flex items-center gap-0.5">
			<button
				type="button"
				disabled={busy}
				onclick={() => nudgeRotate(-90)}
				title="Rotate 90° left"
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-rotate-ccw" class="size-3.5" />
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => nudgeRotate(90)}
				title="Rotate 90° right"
				class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-rotate-cw" class="size-3.5" />
			</button>
		</div>
		<input
			type="range"
			min="-180"
			max="180"
			step="5"
			value={layer.rotate ?? 0}
			disabled={busy}
			oninput={(e) => {
				const deg = Number((e.currentTarget as HTMLInputElement).value);
				onPatch(layer.id, { rotate: deg === 0 ? undefined : deg });
			}}
			aria-label="Layer rotation degrees"
			class="h-1.5 min-w-0 flex-1 accent-warm-500"
		/>
		<button
			type="button"
			disabled={busy || !layer.rotate}
			onclick={() => onPatch(layer.id, { rotate: undefined })}
			title="Reset rotation"
			class="grid size-5 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-30"
		>
			<Icon name="i-lucide-undo-2" class="size-3" />
		</button>
	</div>

	<!-- Per-layer look: same presets the base media uses, scoped to the layer. -->
	<div class="mt-2 flex flex-wrap items-center gap-1">
		<span class="mr-0.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]">Look</span>
		{#each MEME_LOOKS as look (look.id)}
			<button
				type="button"
				disabled={busy}
				onclick={() => onPatch(layer.id, { lookId: look.id === 'none' ? undefined : look.id })}
				aria-pressed={(layer.lookId ?? 'none') === look.id}
				title={look.label}
				class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {(layer.lookId ??
					'none') === look.id
					? 'bg-[var(--brand-fill)] text-white'
					: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
			>
				{look.label}
			</button>
		{/each}
	</div>

	<!-- Ambient motion (layer-motion.ts): one-tap bounce/wiggle/spin/pop/
	     breathe. Phase is media-timed — loops while visible, WYSIWYG export. -->
	<div class="mt-2 flex flex-wrap items-center gap-1">
		<span class="mr-0.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]">Motion</span>
		<button
			type="button"
			disabled={busy}
			onclick={() => onPatch(layer.id, { motionId: undefined })}
			aria-pressed={layerMotionOf(layer.motionId) === 'none'}
			title="No motion — static layer"
			class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {layerMotionOf(
				layer.motionId
			) === 'none'
				? 'bg-[var(--brand-fill)] text-white'
				: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
		>
			None
		</button>
		{#each LAYER_MOTIONS as motion (motion.id)}
			<button
				type="button"
				disabled={busy}
				onclick={() => onPatch(layer.id, { motionId: motion.id })}
				aria-pressed={layerMotionOf(layer.motionId) === motion.id}
				title={`${motion.label} — loops every ${motion.periodSec}s`}
				class="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {layerMotionOf(
					layer.motionId
				) === motion.id
					? 'bg-[var(--brand-fill)] text-white'
					: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
			>
				<Icon name={motion.icon} class="size-3" />
				{motion.label}
			</button>
		{/each}
	</div>
</div>
