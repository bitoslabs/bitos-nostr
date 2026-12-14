<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import RichText from '$lib/components/feed/RichText.svelte';
	import type { TrackedMention } from '$lib/utils/mentions';
	import PowCard from '$lib/components/ui/PowCard.svelte';
	import { powEstimateLabel } from '$lib/stores/pow-prefs.svelte';
	import MemePostCaption from './MemePostCaption.svelte';
	import type { PowProgress } from '$lib/nostr/feed.svelte';
	import { SPLIT_ROLES, TOTAL_BASIS_POINTS, validateSplits, type SplitRow } from '$lib/meme/splits';
	import { ALT_MAX_CHARS } from '$lib/meme/alt-text';
	import type { RemixLicense } from '$lib/meme/remix';
	import {
		DESTINATIONS,
		LICENSE_OPTIONS,
		OUTPUT_FORMATS,
		type MemeDestination,
		type MemeExportFormat,
		type MemeStudioPhase
	} from './meme-studio-config';

	let {
		destinations = $bindable<MemeDestination[]>(['bitz']),
		caption = $bindable(''),
		mentions = $bindable<TrackedMention[]>([]),
		altText = $bindable(''),
		altSuggestion = '',
		open = $bindable(false),
		sensitive = $bindable(),
		showPow = $bindable(),
		license = $bindable(),
		aiAssisted = $bindable(),
		splitsOpen = $bindable(),
		splitRows = $bindable(),
		pow = $bindable(),
		busy,
		phase,
		powProgress,
		writeRelayCount,
		kindNip,
		exportFormat,
		mediaKind,
		videoExportSupported,
		previewUrl,
		posterUrl,
		softCaptionLimit = 300,
		hardCaptionLimit = 1000,
		onCancelMining,
		onPublish,
		onFormat
	}: {
		destinations: MemeDestination[];
		caption: string;
		mentions?: TrackedMention[];
		/** NIP-31 description; empty = publish `altSuggestion`. */
		altText: string;
		/** Derived description of what is actually in the meme. */
		altSuggestion?: string;
		open: boolean;
		sensitive: boolean;
		showPow: boolean;
		license: RemixLicense;
		aiAssisted: boolean;
		splitsOpen: boolean;
		splitRows: SplitRow[];
		pow: number;
		busy: boolean;
		phase: MemeStudioPhase;
		powProgress: PowProgress | null;
		writeRelayCount: number;
		kindNip?: string;
		exportFormat: MemeExportFormat;
		mediaKind: 'image' | 'video' | null;
		videoExportSupported: boolean;
		/** Local staged media used only for the pre-publish visual check. */
		previewUrl?: string;
		/** Creator-picked composed video cover, when one exists. */
		posterUrl?: string | null;
		softCaptionLimit?: number;
		hardCaptionLimit?: number;
		onCancelMining: () => void;
		onPublish: () => void;
		onFormat: (format: MemeExportFormat) => void;
	} = $props();
	const splitCheck = $derived(
		splitRows.length ? validateSplits(splitRows) : ({ ok: true } as const)
	);
	const splitTotal = $derived(splitRows.reduce((sum, row) => sum + row.basisPoints, 0));
	const noteOnly = $derived(destinations.length === 1 && destinations[0] === 'note');
	function toggleDestination(id: MemeDestination) {
		destinations = destinations.includes(id)
			? destinations.length > 1
				? destinations.filter((value) => value !== id)
				: destinations
			: [...destinations, id];
	}
	function addSplitRow() {
		splitRows = [...splitRows, { role: 'video_creator', basisPoints: 0 }];
	}
	function removeSplitRow(row: SplitRow) {
		splitRows = splitRows.filter(
			(candidate) =>
				!(candidate.role === row.role && (candidate.beneficiary ?? '') === (row.beneficiary ?? ''))
		);
	}
	/** Enabling PoW with no remembered effort would look on but mine nothing. */
	function togglePow() {
		if (busy) return;
		showPow = !showPow;
		if (showPow && pow === 0) pow = 20;
	}
</script>

{#if open}
	<!-- Do not use the native dialog element here: it is rendered inside the
	     studio's scrolling panes and some WebKit builds fail to promote it. -->
	<div class="fixed inset-0 z-[100] grid h-full w-full place-items-center p-3 sm:p-5">
		<button
			type="button"
			aria-label="Close publishing details"
			tabindex="-1"
			class="animate-fade absolute inset-0 bg-black/45 backdrop-blur-[3px]"
			onclick={() => {
				if (!busy) open = false;
			}}
		></button>
		<div
			class="surface-card animate-rise relative z-10 flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
			role="dialog"
			aria-modal="true"
			aria-labelledby="publish-details-title"
		>
			<header
				class="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--ui-border-muted)] p-4 sm:p-5"
			>
				<div>
					<h2 id="publish-details-title" class="text-base font-bold">Public publishing details</h2>
					<p class="mt-1 text-[12px] text-[var(--ui-text-muted)]">
						Review your public post, settings and destinations before publishing.
					</p>
				</div>
				<button
					type="button"
					onclick={() => (open = false)}
					disabled={busy}
					aria-label="Close publishing details"
					class="rounded-full p-1 text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
					><Icon name="i-lucide-x" class="size-4" /></button
				>
			</header>
			<div class="min-h-0 scrollbar-thin space-y-5 overflow-y-auto p-4 sm:p-5">
				<section
					aria-label="Public post preview"
					class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)]/60 p-3.5"
				>
					<p
						class="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-[var(--ui-link)]"
					>
						<Icon name="i-lucide-eye" class="size-3.5" />PUBLIC POST PREVIEW
					</p>
					<div class="mt-2.5 flex gap-2">
						<span
							class="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent-fill)] text-white"
							><Icon name="i-lucide-user" class="size-4" /></span
						>
						<div>
							<p class="text-[12px] font-bold">You</p>
							{#if caption.trim()}
								<!-- pre-wrap rides RichText's own span: putting it on the
								     paragraph lets the template's newline + indentation
								     render as a leading gap. -->
								<p class="mt-1 text-[13px] leading-relaxed">
									<RichText content={caption.trim()} class="whitespace-pre-wrap" />
								</p>
							{:else}
								<!-- One text node: `whitespace-pre-wrap` used to preserve the
								     template's newline + indentation as a huge gap. -->
								<p class="mt-1 text-[13px] leading-relaxed text-[var(--ui-text-muted)]">
									No public description — the meme will be posted without a caption.
								</p>
							{/if}
							<div class="mt-2 flex flex-wrap gap-1.5">
								{#each destinations as id (id)}<span
										class="rounded-full bg-primary-500/10 px-2 py-0.5 text-[10px] font-bold text-[var(--ui-link)]"
										>{DESTINATIONS.find((item) => item.id === id)?.label}</span
									>{/each}{#if sensitive}<span
										class="rounded-full bg-warm-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--brand-text)]"
										>Sensitive</span
									>{/if}
							</div>
						</div>
					</div>
					{#if previewUrl}
						<div
							class="relative mt-3 overflow-hidden rounded-xl border border-[var(--ui-border-muted)] bg-black"
						>
							{#if mediaKind === 'video'}
								<video
									src={previewUrl}
									poster={posterUrl || undefined}
									muted
									playsinline
									preload="metadata"
									aria-label={altText.trim() || altSuggestion || 'Video cover preview'}
									class="aspect-[4/5] max-h-64 w-full object-contain"
								></video>
							{:else}
								<img
									src={previewUrl}
									alt={altText.trim() || altSuggestion || 'Meme preview'}
									class="aspect-[4/5] max-h-64 w-full object-contain"
								/>
							{/if}
							<span
								class="absolute right-2 bottom-2 rounded-full bg-black/70 px-2 py-1 text-[10px] font-bold text-white backdrop-blur"
								>{mediaKind === 'video'
									? posterUrl
										? 'Selected cover'
										: 'Video cover'
									: 'Image preview'}</span
							>
						</div>
					{/if}
				</section>
				<section>
					<h3 class="text-[12px] font-bold">{noteOnly ? 'Note text' : 'Public description'}</h3>
					<p class="mt-0.5 text-[11px] text-[var(--ui-text-muted)]">
						{noteOnly
							? 'This will be published as a regular Nostr note (kind 1), with your meme attached.'
							: 'This accompanies the finished meme in each selected destination.'}
					</p>
					<div class="mt-2">
						<MemePostCaption
							bind:value={caption}
							bind:mentions
							{busy}
							softLimit={softCaptionLimit}
							hardLimit={hardCaptionLimit}
						/>
					</div>
				</section>
				<section>
					<div class="flex items-baseline justify-between gap-2">
						<h3 class="text-[12px] font-bold">Alt text</h3>
						<span class="font-mono text-[10px] text-[var(--ui-text-muted)]"
							>{altText.length}/{ALT_MAX_CHARS}</span
						>
					</div>
					<p class="mt-0.5 text-[11px] text-[var(--ui-text-muted)]">
						Describes the meme for screen readers and clients that hide media. Your burned-in
						captions are part of the picture, so this is the only description assistive tech
						receives.
					</p>
					<textarea
						bind:value={altText}
						maxlength={ALT_MAX_CHARS}
						rows="2"
						disabled={busy}
						placeholder={altSuggestion}
						aria-label="Alt text (screen reader description)"
						class="mt-2 w-full resize-none rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] px-3 py-2 text-[12px] leading-relaxed text-[var(--ui-text)] outline-none placeholder:text-[var(--ui-text-muted)] focus:border-[var(--ui-link)] disabled:opacity-60"
					></textarea>
					<div class="mt-1.5 flex items-center justify-between gap-2">
						<span class="text-[10.5px] text-[var(--ui-text-muted)]">
							{altText.trim()
								? 'Rides the publish as a NIP-31 tag.'
								: 'Left empty, the suggestion above is published.'}
						</span>
						<button
							type="button"
							onclick={() => (altText = altSuggestion)}
							disabled={busy || !altSuggestion || altText.trim() === altSuggestion}
							class="shrink-0 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
							>Use suggestion</button
						>
					</div>
				</section>
				<section>
					<h3 class="text-[12px] font-bold">Publish to</h3>
					<div class="mt-2 grid gap-2 sm:grid-cols-3">
						{#each DESTINATIONS as option (option.id)}<button
								type="button"
								onclick={() => toggleDestination(option.id)}
								aria-pressed={destinations.includes(option.id)}
								class="flex items-center gap-2 rounded-xl border p-3 text-left transition {destinations.includes(
									option.id
								)
									? 'border-primary-500 bg-primary-500/10'
									: 'border-[var(--ui-border-muted)] hover:bg-[var(--ui-bg-muted)]'}"
								><Icon name={option.icon} class="size-4 text-[var(--ui-link)]" /><span
									class="min-w-0 flex-1"
									><span class="block text-[12px] font-bold">{option.label}</span><span
										class="block text-[10px] text-[var(--ui-text-muted)]">{option.hint}</span
									></span
								><Icon
									name={destinations.includes(option.id)
										? 'i-lucide-check-circle-2'
										: 'i-lucide-circle'}
									class="size-4 {destinations.includes(option.id)
										? 'text-[var(--ui-link)]'
										: 'text-[var(--ui-text-muted)]'}"
								/></button
							>{/each}
					</div>
				</section>
				<section>
					<h3 class="text-[12px] font-bold">Public media mode</h3>
					<p class="mt-0.5 text-[11px] text-[var(--ui-text-muted)]">
						Choose the file format people will receive.
					</p>
					<div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
						{#each OUTPUT_FORMATS as option (option.id)}{@const unavailable =
								(option.id === 'gif' && mediaKind === 'video') ||
								(option.id === 'video' && !videoExportSupported)}<button
								type="button"
								onclick={() => onFormat(option.id)}
								disabled={busy || unavailable}
								aria-pressed={exportFormat === option.id}
								title={unavailable
									? 'This mode is not available for the current media'
									: option.hint}
								class="rounded-xl border p-2.5 text-left transition {exportFormat === option.id
									? 'border-primary-500 bg-primary-500/10 text-[var(--ui-link)]'
									: 'border-[var(--ui-border-muted)]'} disabled:cursor-not-allowed disabled:opacity-40"
								><span class="block text-[12px] font-bold">{option.label}</span><span
									class="mt-0.5 block text-[10px] text-[var(--ui-text-muted)]">{option.hint}</span
								></button
							>{/each}
					</div>
				</section>
				<section class="grid gap-3 sm:grid-cols-2">
					<button
						type="button"
						onclick={() => (sensitive = !sensitive)}
						aria-pressed={sensitive}
						class="flex items-start gap-2 rounded-xl border p-3 text-left {sensitive
							? 'border-warm-500 bg-warm-500/10 text-[var(--brand-text)]'
							: 'border-[var(--ui-border-muted)]'}"
						><Icon name="i-lucide-eye-off" class="mt-0.5 size-4" /><span
							><span class="block text-[12px] font-bold">Sensitive content</span><span
								class="block text-[10.5px] text-[var(--ui-text-muted)]"
								>Add a public content warning.</span
							></span
						></button
					><label class="rounded-xl border border-[var(--ui-border-muted)] p-3"
						><span class="flex items-center gap-2 text-[12px] font-bold"
							><Icon name="i-lucide-scale" class="size-4" />Remix license</span
						><select
							bind:value={license}
							disabled={busy}
							class="mt-2 w-full bg-transparent text-[11px] font-semibold outline-none"
							>{#each LICENSE_OPTIONS as option (option.code)}<option value={option.code}
									>{option.label}</option
								>{/each}</select
						></label
					>
				</section>
				<section class="rounded-xl border border-[var(--ui-border-muted)] p-3">
					<h3 class="text-[12px] font-bold">Publishing options</h3>
					<p class="mt-0.5 text-[11px] text-[var(--ui-text-muted)]">
						Optional extras — none of these are required to publish.
					</p>
					<div class="mt-2 flex flex-wrap gap-2">
						<button
							type="button"
							onclick={togglePow}
							disabled={busy}
							aria-pressed={showPow}
							title={showPow && pow > 0
								? `PoW on · ${pow} bits · mines ${powEstimateLabel(pow)} at publish`
								: 'Mine anti-spam proof of work before publishing'}
							class="rounded-full px-3 py-1.5 text-[11px] font-bold {showPow
								? 'bg-primary-500/10 text-[var(--ui-link)]'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
							><Icon name="i-lucide-gem" class="mr-1 inline size-3.5" />Rare meme / PoW{#if showPow && pow > 0}<span
									class="ml-1 font-mono">· {pow} bits</span
								>{/if}</button
						><button
							type="button"
							onclick={() => (aiAssisted = !aiAssisted)}
							disabled={busy}
							aria-pressed={aiAssisted}
							class="rounded-full px-3 py-1.5 text-[11px] font-bold {aiAssisted
								? 'bg-primary-500/10 text-[var(--ui-link)]'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
							><Icon name="i-lucide-sparkles" class="mr-1 inline size-3.5" />AI-assisted</button
						><button
							type="button"
							onclick={() => (splitsOpen = !splitsOpen)}
							disabled={busy}
							aria-pressed={splitsOpen}
							class="rounded-full px-3 py-1.5 text-[11px] font-bold {splitsOpen
								? 'bg-primary-500/10 text-[var(--ui-link)]'
								: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
							><Icon name="i-lucide-git-fork" class="mr-1 inline size-3.5" />Splits {splitRows.length
								? `(${splitRows.length})`
								: ''}</button
						>
					</div>
					{#if showPow && destinations.some((destination) => destination !== 'story')}<div
							class="mt-3"
						>
							<PowCard
								bind:pow
								mining={phase === 'mining'}
								progress={powProgress}
								oncancel={onCancelMining}
							/>
						</div>{/if}{#if splitsOpen}<div
							class="mt-3 space-y-2 rounded-lg bg-[var(--ui-bg-muted)] p-2.5"
						>
							{#each splitRows as row, index (index)}<div class="flex items-center gap-2">
									<select
										bind:value={row.role}
										disabled={busy}
										aria-label="Split role"
										class="min-w-0 flex-1 rounded-lg bg-[var(--ui-bg)] px-2 py-1 text-[11px] font-semibold outline-none"
										>{#each SPLIT_ROLES as role (role)}<option value={role}
												>{role.replace(/_/g, ' ')}</option
											>{/each}</select
									><input
										type="number"
										bind:value={row.basisPoints}
										min="0"
										max="10000"
										step="50"
										disabled={busy}
										aria-label="Share in basis points"
										class="w-20 rounded-lg bg-[var(--ui-bg)] px-2 py-1 text-right text-[11px] font-semibold outline-none"
									/><button
										type="button"
										onclick={() => removeSplitRow(row)}
										disabled={busy}
										aria-label="Remove split row"><Icon name="i-lucide-x" class="size-4" /></button
									>
								</div>{/each}<button
								type="button"
								onclick={addSplitRow}
								disabled={busy}
								class="text-[11px] font-bold text-[var(--ui-link)]">+ Add split</button
							>
							<p class="text-[10.5px] font-bold text-[var(--ui-text-muted)]">
								{splitTotal.toLocaleString()} / {TOTAL_BASIS_POINTS.toLocaleString()} bps {#if splitRows.length > 0 && !splitCheck.ok}·
									{splitCheck.error}{/if}
							</p>
						</div>{/if}
				</section>
				<section aria-label="Public media delivery">
					<h3 class="text-[12px] font-bold">Public media delivery</h3>
					<p class="mt-0.5 text-[11px] text-[var(--ui-text-muted)]">
						BitOS is the primary upload. Files under 20 MiB also receive a verified Blossom fallback
						URL; larger files publish from BitOS alone.
					</p>
				</section>
			</div>
			<footer
				class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--ui-border-muted)] p-4 sm:px-5"
			>
				<p class="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--ui-text-muted)]">
					<Icon name="i-lucide-globe" class="size-3.5 shrink-0 text-[var(--ui-link)]" />Public to {writeRelayCount}
					{writeRelayCount === 1 ? 'relay' : 'relays'} · {noteOnly
						? 'kind 1 note'
						: (kindNip ?? 'Nostr')}
				</p>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (open = false)}
						disabled={busy}
						class="rounded-full px-3 py-2 text-[12px] font-bold text-[var(--ui-text-muted)] disabled:opacity-40"
						>Keep editing</button
					><button
						type="button"
						onclick={() => {
							open = false;
							onPublish();
						}}
						disabled={busy || !splitCheck.ok}
						title={showPow && pow > 0
							? `Mines ${pow} bits (${powEstimateLabel(pow)}) before publishing`
							: undefined}
						class="rounded-full bg-[var(--brand-fill)] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-40"
						><Icon
							name={phase === 'mining' ? 'i-lucide-pickaxe' : 'i-lucide-send'}
							class="mr-1 inline size-3.5"
						/>{#if phase === 'mining'}
							Mining {pow} bits…
						{:else if showPow && pow > 0}
							Mine {pow} bits &amp; publish
						{:else}
							{noteOnly ? 'Post note' : 'Publish publicly'}
						{/if}</button
					>
				</div>
			</footer>
		</div>
	</div>
{/if}
