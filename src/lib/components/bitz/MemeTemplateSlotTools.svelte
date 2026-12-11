<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import { memeTemplates } from '$lib/stores/meme-templates.svelte';
	import { memeSlots } from '$lib/stores/meme-slots.svelte';
	import { sharedTemplatesStore } from '$lib/stores/meme-shared-templates.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { templateMarketplace } from '$lib/stores/template-marketplace.svelte';
	import MemeTemplateMarketplace from './MemeTemplateMarketplace.svelte';
	import MemeTemplateDialog from './MemeTemplateDialog.svelte';
	import {
		TEMPLATES,
		IMAGE_LAYOUTS,
		type MemeStudioTemplate,
		type MemeImageLayout
	} from './meme-studio-config';
	import {
		TEMPLATE_CATEGORIES,
		TEMPLATE_PRICE_TIERS,
		type TemplateCategoryId
	} from '$lib/meme/template-marketplace';
	import type { MemeTextOverlay } from '$lib/meme/schema';
	import type { SharedTemplate } from '$lib/meme/shared-templates';

	/**
	 * MemeTemplateSlotTools — the "Templates" tool panel: browse the builtin
	 * catalog, scaffold image layouts, and manage saved layouts, shared
	 * layouts and save points.
	 *
	 * Vertical panel sections (disclosure rows) replace the old chip cluster +
	 * four popovers so every action has one obvious, full-width home.
	 */
	let {
		overlays,
		mediaKind,
		busy,
		dirty,
		slotBusyId,
		templateName = $bindable(''),
		showTemplateSave = $bindable(false),
		slotName = $bindable(''),
		applyTemplate,
		applyImageLayout,
		applySavedTemplate,
		newDraftFromSavedTemplate,
		removeSavedTemplate,
		saveCurrentTemplate,
		openSlot,
		duplicateSlot,
		renameSlot,
		removeSlot,
		saveCurrentSlot,
		currentPubkey = ''
	}: {
		overlays: MemeTextOverlay[];
		mediaKind?: 'image' | 'video';
		busy: boolean;
		dirty: boolean;
		slotBusyId: string | null;
		templateName: string;
		showTemplateSave: boolean;
		slotName: string;
		applyTemplate: (template: MemeStudioTemplate) => void;
		applyImageLayout?: (layout: MemeImageLayout) => void;
		applySavedTemplate: (id: string) => void;
		newDraftFromSavedTemplate: (id: string) => void;
		removeSavedTemplate: (id: string) => void;
		saveCurrentTemplate: () => void;
		openSlot: (id: string) => void | Promise<void>;
		duplicateSlot: (id: string) => void;
		renameSlot: (id: string, label: string) => void;
		removeSlot: (id: string) => void;
		saveCurrentSlot: () => void | Promise<void>;
		currentPubkey?: string;
	} = $props();

	let marketOpen = $state(false);
	let templatesOpen = $state(false);
	let listingOpen = $state(false);
	let listingFor = $state('');
	let listingPrice = $state(0);
	let listingCategory = $state<TemplateCategoryId>('meme');

	// Panel sections start collapsed when empty, expanded when they hold work.
	let layoutsOpen = $state(false);
	let savedOpen = $state(false);
	let sharedOpen = $state(false);
	let slotsOpen = $state(false);

	let renamingSlotId = $state<string | null>(null);
	let renamingSlotLabel = $state('');

	const listingBusyId = $derived(
		listingFor && sharedTemplatesStore.sharingId === listingFor ? listingFor : ''
	);

	function openListing(id: string) {
		listingFor = id;
		listingPrice = 0;
		listingCategory = 'meme';
		listingOpen = true;
	}

	function shareWithListing() {
		const id = listingFor;
		listingFor = '';
		listingOpen = false;
		void sharedTemplatesStore.share(id, {
			...(listingPrice ? { priceSats: listingPrice } : {}),
			category: listingCategory
		});
	}

	function beginRenameSlot(id: string, label: string) {
		renamingSlotId = id;
		renamingSlotLabel = label;
	}
	function commitRenameSlot() {
		if (!renamingSlotId) return;
		renameSlot(renamingSlotId, renamingSlotLabel);
		renamingSlotId = null;
		renamingSlotLabel = '';
	}

	/** NIP-78 import: save the shared layout locally, then apply it onto the
	 * stage through the same append-safe path as any saved template. */
	async function importSharedTemplate(template: SharedTemplate) {
		const saved = await sharedTemplatesStore.import(template);
		if (saved) {
			applySavedTemplate(saved.id);
			toasts.success(`Imported “${saved.label}” — applied to your meme`);
		}
	}

	const rowClass =
		'group flex items-center gap-0.5 rounded-lg px-1 py-1 transition hover:bg-[var(--ui-bg-muted)]';
	const actionIconClass =
		'grid size-6 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-warm-500';
</script>

<div class="flex flex-col gap-3">
	<!-- Primary: the builtin catalog (48 layouts, categorized). -->
	<button
		type="button"
		onclick={() => (templatesOpen = true)}
		disabled={busy}
		title="Browse all templates by category"
		class="flex h-10 w-full items-center gap-2 rounded-xl bg-warm-500 px-3 text-[12.5px] font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-40"
	>
		<Icon name="i-lucide-layout-template" class="size-4" />
		<span class="flex-1 text-left">Browse templates</span>
		<span class="rounded-full bg-white/20 px-1.5 font-mono text-[10.5px]">
			{TEMPLATES.length}
		</span>
	</button>

	<!-- Secondary actions: two equal tiles. -->
	<div class="grid grid-cols-2 gap-1.5">
		<button
			type="button"
			onclick={() => templateMarketplace.openMarket()}
			class="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-primary-500/30 bg-primary-500/10 text-[11.5px] font-bold text-primary-600 transition hover:bg-primary-500/15"
		>
			<Icon name="i-lucide-store" class="size-3.5" />
			Market
		</button>
		<button
			type="button"
			onclick={() => (showTemplateSave = !showTemplateSave)}
			disabled={busy || !overlays.length}
			aria-pressed={showTemplateSave}
			class="flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2 text-[11.5px] font-bold transition disabled:opacity-40 {showTemplateSave
				? 'border-warm-500/50 bg-warm-500/12 text-warm-600'
				: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
		>
			<Icon name="i-lucide-bookmark-plus" class="size-3.5" />
			Save layout
		</button>
	</div>

	{#if showTemplateSave}
		<div class="flex items-center gap-1.5">
			<input
				type="text"
				bind:value={templateName}
				maxlength="40"
				placeholder="Layout name"
				aria-label="Template name"
				onkeydown={(e) => {
					if (e.key === 'Enter') saveCurrentTemplate();
					if (e.key === 'Escape') showTemplateSave = false;
				}}
				class="h-9 min-w-0 flex-1 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[12px] font-semibold outline-none focus:border-warm-500/60"
			/>
			<button
				type="button"
				onclick={saveCurrentTemplate}
				disabled={busy || !overlays.length}
				class="grid size-9 shrink-0 place-items-center rounded-xl bg-warm-500 text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40"
				aria-label="Save template"
			>
				<Icon name="i-lucide-check" class="size-4" />
			</button>
		</div>
	{/if}

	{#if mediaKind === 'image' && applyImageLayout}
		<!-- Image layouts: scaffold caption slots around the picture. -->
		<section>
			<button
				type="button"
				onclick={() => (layoutsOpen = !layoutsOpen)}
				aria-expanded={layoutsOpen}
				class="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)]"
			>
				<Icon name="i-lucide-layout-grid" class="size-3.5 text-[var(--ui-text-muted)]" />
				<span class="flex-1 text-[12px] font-bold text-[var(--ui-text)]">Image layouts</span>
				<span
					class="rounded-full bg-[var(--ui-bg-accented)] px-1.5 font-mono text-[10px] text-[var(--ui-text-muted)]"
				>
					{IMAGE_LAYOUTS.length}
				</span>
				<Icon
					name={layoutsOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'}
					class="size-3.5 text-[var(--ui-text-muted)]"
				/>
			</button>
			{#if layoutsOpen}
				<div class="mt-1 flex flex-col gap-0.5">
					{#each IMAGE_LAYOUTS as layout (layout.id)}
						<button
							type="button"
							onclick={() => applyImageLayout?.(layout)}
							disabled={busy}
							class="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
						>
							<Icon name={layout.icon} class="mt-0.5 size-4 shrink-0 text-primary-600" />
							<span class="min-w-0">
								<span class="block truncate text-[12px] font-bold text-[var(--ui-text)]">
									{layout.label}
								</span>
								<span class="block text-[10.5px] leading-snug text-[var(--ui-text-muted)]">
									{layout.hint}
								</span>
							</span>
						</button>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	<!-- Saved layouts (this device). -->
	<section>
		<button
			type="button"
			onclick={() => (savedOpen = !savedOpen)}
			aria-expanded={savedOpen}
			class="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)]"
		>
			<Icon name="i-lucide-bookmark" class="size-3.5 text-[var(--ui-text-muted)]" />
			<span class="flex-1 text-[12px] font-bold text-[var(--ui-text)]">Saved layouts</span>
			<span
				class="rounded-full bg-[var(--ui-bg-accented)] px-1.5 font-mono text-[10px] text-[var(--ui-text-muted)]"
			>
				{memeTemplates.list.length}
			</span>
			<Icon
				name={savedOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'}
				class="size-3.5 text-[var(--ui-text-muted)]"
			/>
		</button>
		{#if savedOpen}
			{#if memeTemplates.list.length}
				<div class="mt-1 max-h-64 overflow-y-auto">
					{#each memeTemplates.list as saved (saved.id)}
						<div class={rowClass}>
							<button
								type="button"
								onclick={() => applySavedTemplate(saved.id)}
								disabled={busy}
								title="Apply this layout"
								class="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
							>
								<Icon name={saved.icon} class="size-4 shrink-0 text-warm-500" />
								<span class="min-w-0 flex-1">
									<span class="block truncate text-[12px] font-bold text-[var(--ui-text)]">
										{saved.label}
									</span>
									<span class="block text-[10.5px] text-[var(--ui-text-muted)]">
										{saved.overlays.length} caption{saved.overlays.length === 1 ? '' : 's'}
									</span>
								</span>
							</button>
							<button
								type="button"
								onclick={() => sharedTemplatesStore.share(saved.id)}
								disabled={busy || sharedTemplatesStore.sharingId === saved.id}
								aria-label={`Share template ${saved.label} to Nostr`}
								title={currentPubkey ? 'Share this layout to Nostr' : 'Sign in to share layouts'}
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-primary-600 focus-visible:opacity-100 disabled:opacity-40"
							>
								<Icon
									name={sharedTemplatesStore.sharingId === saved.id
										? 'i-lucide-loader-circle'
										: 'i-lucide-globe-2'}
									class="size-3.5 {sharedTemplatesStore.sharingId === saved.id
										? 'animate-spin'
										: ''}"
								/>
							</button>
							<button
								type="button"
								onclick={() => newDraftFromSavedTemplate(saved.id)}
								disabled={busy}
								aria-label={`Create a new meme from template ${saved.label}`}
								title="Create a new meme from this template"
								class="{actionIconClass} opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-40"
							>
								<Icon name="i-lucide-copy-plus" class="size-3.5" />
							</button>
							<button
								type="button"
								onclick={() => openListing(saved.id)}
								disabled={busy || sharedTemplatesStore.sharingId === saved.id}
								aria-label={`Share template ${saved.label} with a market price`}
								title="List on the marketplace with a zap price"
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-primary-600 focus-visible:opacity-100 disabled:opacity-40"
							>
								<Icon name="i-lucide-store" class="size-3.5" />
							</button>
							<button
								type="button"
								onclick={() => removeSavedTemplate(saved.id)}
								aria-label={`Delete template ${saved.label}`}
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-[var(--tone-error-text)] focus-visible:opacity-100"
							>
								<Icon name="i-lucide-trash-2" class="size-3.5" />
							</button>
						</div>
					{/each}
				</div>
			{:else}
				<p class="px-1 py-2 text-[11.5px] leading-snug text-[var(--ui-text-muted)]">
					Nothing saved yet — build a layout, then hit
					<span class="font-bold text-[var(--ui-text-muted)]">Save layout</span>.
				</p>
			{/if}
		{/if}
	</section>

	<!-- Shared layouts (NIP-78, from other creators). -->
	<section>
		<button
			type="button"
			onclick={() => (sharedOpen = !sharedOpen)}
			aria-expanded={sharedOpen}
			class="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)]"
		>
			<Icon name="i-lucide-globe-2" class="size-3.5 text-[var(--ui-text-muted)]" />
			<span class="flex-1 text-[12px] font-bold text-[var(--ui-text)]">Shared with everyone</span>
			<span
				class="rounded-full bg-[var(--ui-bg-accented)] px-1.5 font-mono text-[10px] text-[var(--ui-text-muted)]"
			>
				{sharedTemplatesStore.list.length}
			</span>
			<Icon
				name={sharedOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'}
				class="size-3.5 text-[var(--ui-text-muted)]"
			/>
		</button>
		{#if sharedOpen}
			<button
				type="button"
				class="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--ui-bg-muted)] px-3 py-1.5 text-[11.5px] font-bold text-primary-600 transition hover:bg-primary-500/10"
				disabled={sharedTemplatesStore.loading}
				onclick={() => void sharedTemplatesStore.load()}
			>
				<Icon
					name="i-lucide-refresh-cw"
					class="size-3.5 {sharedTemplatesStore.loading ? 'animate-spin' : ''}"
				/>
				{sharedTemplatesStore.loading ? 'Searching relays…' : 'Refresh from relays'}
			</button>
			{#if sharedTemplatesStore.list.length}
				<div class="mt-1 max-h-64 overflow-y-auto">
					{#each sharedTemplatesStore.list as shared (shared.eventId)}
						<button
							type="button"
							onclick={() => void importSharedTemplate(shared)}
							class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)]"
						>
							<Icon name={shared.icon} class="size-3.5 shrink-0 text-primary-600" />
							<span class="min-w-0 flex-1">
								<span class="block truncate text-[12px] font-semibold text-[var(--ui-text)]">
									{shared.label}
								</span>
								<span class="block text-[10.5px] text-[var(--ui-text-muted)]">
									{shared.overlays.length} caption{shared.overlays.length === 1 ? '' : 's'}
									{#if shared.creatorPubkey === currentPubkey}· yours{/if}
								</span>
							</span>
							{#if sharedTemplatesStore.importingId === shared.eventId}
								<Icon
									name="i-lucide-loader-circle"
									class="size-3.5 animate-spin text-primary-600"
								/>
							{:else}
								<Icon name="i-lucide-download" class="size-3.5 text-[var(--ui-text-muted)]" />
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		{/if}
	</section>

	<!-- Save points: named checkpoints inside the current work. -->
	<section>
		<button
			type="button"
			onclick={() => (slotsOpen = !slotsOpen)}
			aria-expanded={slotsOpen}
			class="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition hover:bg-[var(--ui-bg-muted)]"
		>
			<Icon name="i-lucide-save" class="size-3.5 text-[var(--ui-text-muted)]" />
			<span class="flex-1 text-[12px] font-bold text-[var(--ui-text)]">Save points</span>
			<span
				class="rounded-full bg-[var(--ui-bg-accented)] px-1.5 font-mono text-[10px] text-[var(--ui-text-muted)]"
			>
				{memeSlots.list.length}
			</span>
			<Icon
				name={slotsOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'}
				class="size-3.5 text-[var(--ui-text-muted)]"
			/>
		</button>
		{#if slotsOpen}
			<div class="mt-1 flex items-center gap-1.5">
				<input
					type="text"
					bind:value={slotName}
					maxlength="40"
					placeholder="Name this save point"
					aria-label="Save point name"
					disabled={busy || !dirty}
					onkeydown={(e) => {
						if (e.key === 'Enter') void saveCurrentSlot();
					}}
					class="h-9 min-w-0 flex-1 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[12px] font-semibold outline-none focus:border-primary-500/60 disabled:opacity-40"
				/>
				<button
					type="button"
					onclick={() => void saveCurrentSlot()}
					disabled={busy || !dirty}
					class="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-primary-500 px-2.5 text-[11.5px] font-bold text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40"
				>
					<Icon name="i-lucide-save" class="size-3.5" /> Save
				</button>
			</div>
			{#if memeSlots.list.length}
				<div class="mt-1 max-h-64 overflow-y-auto">
					{#each memeSlots.list as slot (slot.id)}
						<div class={rowClass}>
							<button
								type="button"
								onclick={() => {
									if (renamingSlotId !== slot.id) void openSlot(slot.id);
								}}
								disabled={busy || !!slotBusyId}
								title="Restore this save point"
								class="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
							>
								<Icon
									name={slotBusyId === slot.id ? 'i-lucide-loader-circle' : 'i-lucide-history'}
									class="size-4 shrink-0 text-primary-600 {slotBusyId === slot.id
										? 'animate-spin'
										: ''}"
								/>
								<span class="min-w-0 flex-1">
									{#if renamingSlotId === slot.id}
										<input
											bind:value={renamingSlotLabel}
											maxlength="40"
											aria-label="Save point name"
											onkeydown={(event) => {
												if (event.key === 'Enter') commitRenameSlot();
												if (event.key === 'Escape') renamingSlotId = null;
											}}
											class="h-6 w-full rounded border border-primary-500/50 bg-[var(--ui-bg)] px-1.5 text-[12px] font-bold outline-none"
										/>
									{:else}
										<span class="block truncate text-[12px] font-bold text-[var(--ui-text)]">
											{slot.label}
										</span>
									{/if}
									<span class="block text-[10.5px] text-[var(--ui-text-muted)]">
										{new Date(slot.savedAt).toLocaleDateString()} ·
										{slot.overlays.length} caption{slot.overlays.length === 1 ? '' : 's'}
										{slot.sfxCues.length
											? ` · ${slot.sfxCues.length} cue${slot.sfxCues.length === 1 ? '' : 's'}`
											: ''}
										{#if !slot.media}
											· no media
										{/if}
									</span>
								</span>
							</button>
							<button
								type="button"
								onclick={() => duplicateSlot(slot.id)}
								aria-label={`Duplicate save point ${slot.label}`}
								title="Duplicate this save point"
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-primary-600 focus-visible:opacity-100"
							>
								<Icon name="i-lucide-copy" class="size-3.5" />
							</button>
							<button
								type="button"
								onclick={() => beginRenameSlot(slot.id, slot.label)}
								aria-label={`Rename save point ${slot.label}`}
								title="Rename this save point"
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-primary-600 focus-visible:opacity-100"
							>
								<Icon name="i-lucide-pencil" class="size-3.5" />
							</button>
							{#if renamingSlotId === slot.id}
								<button
									type="button"
									onclick={commitRenameSlot}
									aria-label={`Save name for ${slot.label}`}
									class="grid size-6 shrink-0 place-items-center rounded-full text-primary-600 hover:bg-primary-500/10"
								>
									<Icon name="i-lucide-check" class="size-3.5" />
								</button>
							{/if}
							<button
								type="button"
								onclick={() => removeSlot(slot.id)}
								aria-label={`Delete save point ${slot.label}`}
								class="{actionIconClass} opacity-0 group-hover:opacity-100 hover:text-[var(--tone-error-text)] focus-visible:opacity-100"
							>
								<Icon name="i-lucide-trash-2" class="size-3.5" />
							</button>
						</div>
					{/each}
				</div>
			{:else}
				<p class="px-1 py-2 text-[11.5px] leading-snug text-[var(--ui-text-muted)]">
					No save points yet — name your work above to return to it later.
				</p>
			{/if}
		{/if}
	</section>

	<MemeTemplateMarketplace bind:open={marketOpen} onImport={() => (marketOpen = false)} />

	<!-- Categorized builtin templates (replaces the 48 inline chips). -->
	<MemeTemplateDialog bind:open={templatesOpen} {busy} {applyTemplate} />

	<!-- Market listing: price + category for the next shared template -->
	<Dialog bind:open={listingOpen} title="List on Bitz Templates">
		<p class="pb-3 text-[11.5px] text-[var(--ui-text-muted)]">
			Buyers zap you directly to unlock — you keep the full amount.
		</p>
		<div class="flex flex-wrap gap-1.5 pb-3">
			{#each TEMPLATE_PRICE_TIERS as tier (tier)}
				<button
					type="button"
					onclick={() => (listingPrice = tier)}
					class="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition {listingPrice ===
					tier
						? 'bg-primary-500/20 text-primary-600'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)] hover:bg-primary-500/10'}"
				>
					{tier === 0 ? 'Free' : `⚡${tier}`}
				</button>
			{/each}
		</div>
		<div class="flex flex-wrap gap-1.5 pb-4">
			{#each TEMPLATE_CATEGORIES.filter((c) => c.id !== 'trending' && c.id !== 'new') as cat (cat.id)}
				<button
					type="button"
					onclick={() => (listingCategory = cat.id)}
					class="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition {listingCategory ===
					cat.id
						? 'bg-warm-500/20 text-warm-600'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text-muted)] hover:bg-warm-500/10'}"
				>
					{cat.label}
				</button>
			{/each}
		</div>
		<div class="flex justify-end gap-2">
			<button
				type="button"
				onclick={() => (listingOpen = false)}
				class="rounded-full px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)]"
				>Cancel</button
			>
			<button
				type="button"
				onclick={shareWithListing}
				disabled={!!listingBusyId}
				class="flex items-center gap-1 rounded-full bg-primary-500 px-3 py-1.5 text-[12px] font-bold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40"
			>
				<Icon
					name={listingBusyId ? 'i-lucide-loader-circle' : 'i-lucide-zap'}
					class="size-3.5 {listingBusyId ? 'animate-spin' : ''}"
				/>
				Share
			</button>
		</div>
	</Dialog>
</div>
