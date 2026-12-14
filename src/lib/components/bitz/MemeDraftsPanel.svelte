<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import { memeSlots, type MemeSlot } from '$lib/stores/meme-slots.svelte';

	/**
	 * MemeDraftsPanel — the studio's draft manager (desktop parity with the
	 * mobile Drafts sheet): new draft, save the current work, then resume,
	 * rename, duplicate or delete a saved draft.
	 *
	 * Drafts are the same `memeSlots` checkpoints the studio home lists, so a
	 * save here is resumable from either surface.
	 */
	let {
		busy = false,
		dirty = false,
		slotBusyId = '',
		currentSlotId = null,
		slotName = $bindable(''),
		onSave,
		onNewDraft,
		onOpen,
		onDuplicate,
		onRename,
		onRemove
	}: {
		busy?: boolean;
		dirty?: boolean;
		/** Draft currently restoring — shows the row spinner. */
		slotBusyId?: string;
		/** Draft the editor is on (badge + "save" updates it in place). */
		currentSlotId?: string | null;
		slotName: string;
		onSave: () => void | Promise<void>;
		onNewDraft: () => void;
		onOpen: (id: string) => void | Promise<void>;
		onDuplicate: (id: string) => void;
		onRename: (id: string, label: string) => void;
		onRemove: (id: string) => void;
	} = $props();

	let renamingId = $state<string | null>(null);
	let renamingLabel = $state('');

	function beginRename(slot: MemeSlot): void {
		renamingId = slot.id;
		renamingLabel = slot.label;
	}
	function commitRename(): void {
		if (!renamingId) return;
		const label = renamingLabel.trim();
		if (label) onRename(renamingId, label);
		renamingId = null;
		renamingLabel = '';
	}

	function thumbOf(slot: MemeSlot): string | null {
		return slot.media?.previewDataUrl ?? slot.media?.dataUrl ?? null;
	}

	function mediaIcon(slot: MemeSlot): string {
		if (slot.mediaKindValue === 'video') return 'i-lucide-film';
		if (slot.mediaKindValue === 'image') return 'i-lucide-image';
		return 'i-lucide-type';
	}

	function agoLabel(savedAt: number): string {
		const sec = Math.max(1, Math.round((Date.now() - savedAt) / 1000));
		if (sec < 60) return `${sec}s ago`;
		const min = Math.round(sec / 60);
		if (min < 60) return `${min}m ago`;
		const hr = Math.round(min / 60);
		if (hr < 24) return `${hr}h ago`;
		return `${Math.round(hr / 24)}d ago`;
	}

	const rowActionClass =
		'grid size-6 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--brand-text)]';
</script>

<div class="flex flex-col gap-3">
	<!-- New draft (banks the current work first — see MemeStudio.requestNew). -->
	<button
		type="button"
		disabled={busy}
		onclick={onNewDraft}
		class="flex items-center gap-2.5 rounded-xl border border-dashed border-[var(--ui-border-accented)] bg-[var(--ui-bg-muted)] px-3 py-2.5 text-left transition hover:border-warm-500/50 hover:bg-[var(--ui-bg-accented)] active:scale-[0.99] disabled:opacity-40"
	>
		<span
			class="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--ui-bg)] text-warm-500"
		>
			<Icon name="i-lucide-plus" class="size-4" />
		</span>
		<span class="min-w-0">
			<span class="block text-[12px] font-bold text-[var(--ui-text)]">New draft</span>
			<span class="block text-[10.5px] text-[var(--ui-text-muted)]"
				>Clear the canvas and start fresh</span
			>
		</span>
	</button>

	<!-- Save / update the current draft. -->
	<div class="flex items-center gap-1.5">
		<input
			type="text"
			bind:value={slotName}
			maxlength="40"
			placeholder={currentSlotId ? 'Update this draft…' : 'Name this draft…'}
			aria-label="Draft name"
			disabled={busy || !dirty}
			onkeydown={(e) => {
				if (e.key === 'Enter') void onSave();
			}}
			class="h-9 min-w-0 flex-1 rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[12px] font-semibold outline-none placeholder:font-normal placeholder:text-[var(--ui-text-muted)] focus:border-warm-500/60 disabled:opacity-40"
		/>
		<button
			type="button"
			onclick={() => void onSave()}
			disabled={busy || !dirty}
			title={currentSlotId ? 'Update the current draft' : 'Save this work as a draft'}
			class="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--brand-fill)] px-2.5 text-[11.5px] font-bold text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40"
		>
			<Icon name="i-lucide-save" class="size-3.5" />
			{currentSlotId ? 'Update' : 'Save'}
		</button>
	</div>

	{#if memeSlots.list.length}
		<div class="flex flex-col gap-1.5">
			{#each memeSlots.list as slot (slot.id)}
				{@const thumb = thumbOf(slot)}
				{@const isCurrent = slot.id === currentSlotId}
				<div
					class="flex items-center gap-2 rounded-xl border px-1.5 py-1.5 transition {isCurrent
						? 'border-warm-500/50 bg-warm-500/8'
						: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)]'}"
				>
					<button
						type="button"
						disabled={busy || !!slotBusyId}
						onclick={() => void onOpen(slot.id)}
						title="Resume “{slot.label}”"
						class="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-40"
					>
						<span
							class="relative grid h-11 w-9 shrink-0 place-items-center overflow-hidden rounded-md bg-black/40"
						>
							{#if thumb}
								<img src={thumb} alt="" class="size-full object-cover" />
							{:else}
								<Icon name={mediaIcon(slot)} class="size-4 text-white/60" />
							{/if}
							{#if slotBusyId === slot.id}
								<span class="absolute inset-0 grid place-items-center bg-black/50">
									<Icon name="i-lucide-loader-circle" class="size-4 animate-spin text-white" />
								</span>
							{/if}
						</span>
						<span class="min-w-0 flex-1">
							{#if renamingId === slot.id}
								<input
									bind:value={renamingLabel}
									maxlength="40"
									aria-label="Draft name"
									onclick={(e) => e.stopPropagation()}
									onkeydown={(event) => {
										event.stopPropagation();
										if (event.key === 'Enter') commitRename();
										if (event.key === 'Escape') renamingId = null;
									}}
									onblur={commitRename}
									class="h-6 w-full rounded border border-warm-500/50 bg-[var(--ui-bg)] px-1.5 text-[12px] font-bold outline-none"
								/>
							{:else}
								<span class="flex min-w-0 items-center gap-1">
									<span class="truncate text-[12px] font-bold text-[var(--ui-text)]">
										{slot.label}
									</span>
									{#if isCurrent}
										<span
											class="shrink-0 rounded-full bg-warm-500/15 px-1 py-px text-[9px] font-bold text-[var(--brand-text)]"
										>
											Editing
										</span>
									{/if}
								</span>
							{/if}
							<span class="block truncate text-[10.5px] text-[var(--ui-text-muted)]">
								{slot.overlays.length} caption{slot.overlays.length === 1 ? '' : 's'}
								{slot.sfxCues.length
									? ` · ${slot.sfxCues.length} cue${slot.sfxCues.length === 1 ? '' : 's'}`
									: ''}
								{#if slot.imageLayers.length}
									· {slot.imageLayers.length} layer{slot.imageLayers.length === 1 ? '' : 's'}
								{/if}
								· {agoLabel(slot.savedAt)}
							</span>
						</span>
					</button>
					<button
						type="button"
						onclick={() => beginRename(slot)}
						aria-label="Rename draft {slot.label}"
						title="Rename"
						class={rowActionClass}
					>
						<Icon name="i-lucide-pencil" class="size-3.5" />
					</button>
					<button
						type="button"
						onclick={() => onDuplicate(slot.id)}
						aria-label="Duplicate draft {slot.label}"
						title="Duplicate"
						class={rowActionClass}
					>
						<Icon name="i-lucide-copy" class="size-3.5" />
					</button>
					<button
						type="button"
						onclick={() => onRemove(slot.id)}
						aria-label="Delete draft {slot.label}"
						title="Delete"
						class="{rowActionClass} hover:text-[var(--tone-error-text)]"
					>
						<Icon name="i-lucide-trash-2" class="size-3.5" />
					</button>
				</div>
			{/each}
		</div>
	{:else}
		<p class="px-1 py-3 text-[11.5px] leading-snug text-[var(--ui-text-muted)]">
			No drafts yet — save the current work above, or exit with work on the canvas and it lands
			here.
		</p>
	{/if}
</div>
