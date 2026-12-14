<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import {
		EXPORT_FPS_OPTIONS,
		EXPORT_IMAGE_QUALITY_OPTIONS,
		EXPORT_QUALITY_OPTIONS,
		STILL_FORMAT_OPTIONS,
		exportSettings
	} from '$lib/stores/export-settings.svelte';
	import { STILL_MOTIONS } from '$lib/meme/still-motion';
	import {
		OUTPUT_FORMATS,
		type MemeExportFormat,
		type MemeStudioPhase
	} from './meme-studio-config';

	const settingsPopoverId = `export-settings-${Math.random().toString(36).slice(2, 8)}`;

	let {
		captionCount,
		captionsOutsideFeed = 0,
		kindLabel,
		mediaKind,
		width,
		height,
		mediaLoaded,
		busy,
		canPost,
		signedIn = true,
		progressLabel,
		progress,
		phase,
		destinations,
		exportFormat,
		outputFormatLabel,
		videoExportSupported,
		onFormat,
		onCancel,
		onExport,
		onPublish
	}: {
		captionCount: number;
		/** Captions whose anchor sits outside the 4:5 feed crop (0 = clean). */
		captionsOutsideFeed?: number;
		kindLabel: string;
		mediaKind: 'image' | 'video' | null;
		width: number;
		height: number;
		mediaLoaded: boolean;
		busy: boolean;
		canPost: boolean;
		/** Guests can compose and export; publishing needs a Nostr key. */
		signedIn?: boolean;
		progressLabel: string;
		progress: number;
		phase: MemeStudioPhase;
		destinations: Array<'bitz' | 'story' | 'note'>;
		exportFormat: MemeExportFormat;
		outputFormatLabel: 'Image' | 'GIF' | 'Video';
		videoExportSupported: boolean;
		onFormat: (format: MemeExportFormat) => void;
		onCancel: () => void;
		onExport: () => void;
		onPublish: () => void;
	} = $props();

	const exportActionLabel = $derived(`Export ${outputFormatLabel}`);
	const publishActionLabel = $derived(
		destinations.length > 1
			? `Publish to ${destinations.length} places`
			: destinations[0] === 'story'
				? `Post ${outputFormatLabel} story`
				: destinations[0] === 'note'
					? `Post ${outputFormatLabel} note`
					: `Publish ${outputFormatLabel} meme`
	);
</script>

<footer
	class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--ui-border-muted)] px-4 py-3"
>
	<div class="flex min-w-0 items-center gap-2 text-[11px] text-[var(--ui-text-muted)]">
		<Icon name="i-lucide-info" class="size-3.5 shrink-0" />
		<span class="truncate">
			{captionCount} caption{captionCount === 1 ? '' : 's'} · {kindLabel}
			{width}×{height}
			{#if captionsOutsideFeed > 0}
				<!-- The same count the stage's crop toggle badges, moved to where
				     the export actually happens. -->
				<span class="font-bold text-[var(--tone-warning-text)]">
					· {captionsOutsideFeed} cut in 4:5
				</span>
			{/if}
		</span>
	</div>
	<div
		class="hidden items-center gap-0.5 rounded-full bg-[var(--ui-bg-muted)] p-0.5 sm:flex"
		role="group"
		aria-label="Output format"
	>
		{#each OUTPUT_FORMATS as format (format.id)}
			{@const disabled =
				format.id === 'gif' && mediaKind === 'video'
					? 'GIF export needs an image or GIF base'
					: format.id === 'video' && !videoExportSupported
						? 'This browser cannot record video'
						: ''}
			<button
				type="button"
				disabled={busy || !!disabled}
				onclick={() => onFormat(format.id)}
				aria-pressed={exportFormat === format.id}
				title={disabled || format.hint}
				class="rounded-full px-2.5 py-1 text-[11px] font-bold transition {exportFormat === format.id
					? 'bg-[var(--ui-bg)] text-[var(--ui-text)] shadow-sm'
					: disabled
						? 'cursor-not-allowed text-[var(--ui-text-muted)] opacity-50'
						: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
			>
				{format.label}
			</button>
		{/each}
	</div>
	<div class="flex items-center gap-2">
		<Popover
			id={settingsPopoverId}
			float
			keepOpenOnContentClick
			placement="top-end"
			width="auto"
			label="Export settings"
			triggerClass="grid size-8 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
			triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
		>
			{#snippet trigger()}
				<Icon name="i-lucide-sliders-horizontal" class="size-4" />
			{/snippet}
			<div class="w-64 max-w-[80vw] p-3">
				<p class="mb-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase">
					Frame rate
				</p>
				<div class="grid grid-cols-3 gap-1">
					{#each EXPORT_FPS_OPTIONS as fps (fps)}
						<button
							type="button"
							onclick={() => exportSettings.setFps(fps)}
							aria-pressed={exportSettings.fps === fps}
							class="h-7 rounded-lg font-mono text-[11px] font-bold transition {exportSettings.fps ===
							fps
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							{fps} fps
						</button>
					{/each}
				</div>
				<p
					class="mt-2.5 mb-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
				>
					Video quality
				</p>
				<div class="grid grid-cols-3 gap-1">
					{#each EXPORT_QUALITY_OPTIONS as option (option.id)}
						<button
							type="button"
							onclick={() => exportSettings.setQuality(option.id)}
							aria-pressed={exportSettings.quality === option.id}
							title="{option.mbps} Mbps"
							class="h-7 rounded-lg text-[11px] font-bold transition {exportSettings.quality ===
							option.id
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							{option.label}
						</button>
					{/each}
				</div>
				<p
					class="mt-2.5 mb-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
				>
					Still format
				</p>
				<div class="grid grid-cols-2 gap-1">
					{#each STILL_FORMAT_OPTIONS as option (option.id)}
						<button
							type="button"
							onclick={() => exportSettings.setStillFormat(option.id)}
							aria-pressed={exportSettings.stillFormat === option.id}
							title={option.hint}
							class="h-7 rounded-lg text-[11px] font-bold transition {exportSettings.stillFormat ===
							option.id
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							{option.label}
						</button>
					{/each}
				</div>
				{#if exportSettings.stillFormat === 'jpeg'}
					<p
						class="mt-2.5 mb-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						Image quality (JPEG)
					</p>
					<div class="grid grid-cols-3 gap-1">
						{#each EXPORT_IMAGE_QUALITY_OPTIONS as option (option.id)}
							<button
								type="button"
								onclick={() => exportSettings.setImageQuality(option.id)}
								aria-pressed={exportSettings.imageQuality === option.id}
								class="h-7 rounded-lg text-[11px] font-bold transition {exportSettings.imageQuality ===
								option.id
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
							>
								{option.label}
							</button>
						{/each}
					</div>
				{/if}
				<p
					class="mt-2.5 mb-1 text-[10px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
				>
					Still motion (photos)
				</p>
				<div class="grid grid-cols-3 gap-1" role="group" aria-label="Still motion">
					{#each STILL_MOTIONS as motion (motion.id)}
						<button
							type="button"
							onclick={() => exportSettings.setStillMotion(motion.id)}
							aria-pressed={exportSettings.stillMotion === motion.id}
							title={motion.hint}
							class="h-7 rounded-lg text-[11px] font-bold transition {exportSettings.stillMotion ===
							motion.id
								? 'bg-[var(--brand-fill)] text-white'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							{motion.label}
						</button>
					{/each}
				</div>
				<p class="mt-2 text-[10px] leading-snug text-[var(--ui-text-muted)]">
					A slow camera move for photo memes. Picking one lets a silent still export as video.
				</p>
				<p class="mt-2 text-[10px] leading-snug text-[var(--ui-text-muted)]">
					Applies to exports and publishing. GIF timing follows the source frames.
				</p>
			</div>
		</Popover>
		<button
			type="button"
			onclick={onCancel}
			disabled={busy}
			class="h-9 rounded-full px-4 text-[13px] font-bold text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)] disabled:opacity-40"
		>
			Cancel
		</button>
		<button
			type="button"
			onclick={onExport}
			disabled={!mediaLoaded || busy}
			title={`Render and download as ${outputFormatLabel} — same output as publishing`}
			class="inline-flex h-9 items-center gap-2 rounded-full border border-[var(--ui-border-muted)] px-3 text-[13px] font-bold whitespace-nowrap text-[var(--ui-text)] transition hover:border-warm-500/50 hover:bg-warm-500/10 hover:text-[var(--brand-text)] active:scale-95 disabled:pointer-events-none disabled:opacity-40 sm:px-4"
		>
			<Icon name="i-lucide-download" class="size-4" />
			<span>{exportActionLabel}</span>
		</button>
		{#if signedIn}
			<button
				type="button"
				onclick={onPublish}
				disabled={!canPost || busy}
				title={publishActionLabel}
				class="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--brand-fill)] px-3 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 disabled:pointer-events-none disabled:opacity-40 sm:px-5"
			>
				{#if busy}
					<Icon name="i-lucide-loader-circle" class="size-4 animate-spin" />
					{progressLabel || 'Working…'}{#if phase === 'rendering' || phase === 'uploading'}
						· {Math.round(progress)}%{/if}
				{:else}
					<Icon name="i-lucide-send" class="size-4" />
					{publishActionLabel}
				{/if}
			</button>
		{:else}
			<a
				href="/welcome"
				title="Publishing needs a Nostr key — the export still works"
				class="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--brand-fill)] px-3 text-[13px] font-bold whitespace-nowrap text-white transition hover:brightness-110 active:scale-95 sm:px-5"
			>
				<Icon name="i-lucide-log-in" class="size-4" />
				Sign in to publish
			</a>
		{/if}
	</div>
</footer>
