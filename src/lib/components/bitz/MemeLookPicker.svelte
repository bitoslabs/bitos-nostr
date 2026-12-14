<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import Popover from '$lib/components/ui/Popover.svelte';
	import { MEME_LOOKS, memeLookOf, type MemeLookId } from '$lib/meme/look';
	import {
		ADJUST_RANGE,
		DEFAULT_ADJUST,
		isNeutralAdjust,
		type MemeAdjust
	} from '$lib/meme/media-filter';

	/**
	 * MemeLookPicker — one-tap color-grade presets for the BASE media, plus the
	 * manual brightness/contrast/saturation fix-up.
	 * Preview = CSS filter, export = ctx.filter (same syntax) — WYSIWYG by
	 * construction. Pure controls: the parent owns the state via callbacks.
	 * (Extracted from MemeStudio's tool rail — SRP split.)
	 *
	 * `inline` renders the chips straight into the studio tool panel.
	 */
	let {
		id,
		lookId,
		onPick,
		intensity = 1,
		onIntensity,
		adjust = DEFAULT_ADJUST,
		onAdjust,
		inline = false,
		float = true
	}: {
		id: string;
		lookId: string;
		onPick: (id: MemeLookId) => void;
		/** 0–1 strength of the selected look (missing = full strength). */
		intensity?: number;
		/** Omit to hide the strength slider (read-only popover use). */
		onIntensity?: (intensity: number) => void;
		/** Manual correction dials; omit `onAdjust` to hide them. */
		adjust?: MemeAdjust;
		onAdjust?: (adjust: MemeAdjust) => void;
		inline?: boolean;
		float?: boolean;
	} = $props();

	const current = $derived(MEME_LOOKS.find((look) => look.id === lookId) ?? null);
	const hasLook = $derived(!!current && current.id !== 'none');
	const percent = $derived(Math.round(Math.min(1, Math.max(0, intensity)) * 100));
	const tuned = $derived(!isNeutralAdjust(adjust));
	const ADJUST_DIALS = [
		{ key: 'brightness', label: 'Bright' },
		{ key: 'contrast', label: 'Contrast' },
		{ key: 'saturation', label: 'Satur.' }
	] as const;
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
							? 'border-warm-500 bg-warm-500/15 text-[var(--brand-text)]'
							: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)] hover:border-warm-500/40 hover:text-[var(--ui-text)]'}"
					>
						{look.label}
					</button>
				{/each}
			</div>
			<!-- Strength: a preset at 100% is a statement, at 40% it grades the
			     shot. Folding the chain toward identity keeps preview == export
			     because both read the same scaled string. -->
			{#if hasLook && onIntensity}
				<label class="flex items-center gap-2">
					<span class="w-11 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)] uppercase">
						Strength
					</span>
					<input
						type="range"
						min="0"
						max="1"
						step="0.05"
						value={intensity}
						oninput={(e) => onIntensity?.(Number(e.currentTarget.value))}
						aria-label="Look strength"
						aria-valuetext={`${percent}%`}
						class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
					/>
					<span
						class="w-8 shrink-0 text-right font-mono text-[10px] text-[var(--ui-text-muted)] tabular-nums"
					>
						{percent}%
					</span>
				</label>
			{/if}
			<!-- Manual correction: the fix-up that sits after the grade. Neutral
			     is 1, so an untouched project composes to the same filter as
			     before the dials existed. -->
			{#if onAdjust}
				<div class="rounded-lg border border-[var(--ui-border-muted)] p-1.5">
					<div class="mb-1 flex items-center justify-between">
						<span class="text-[9.5px] font-bold text-[var(--ui-text-muted)] uppercase">Adjust</span>
						{#if tuned}
							<button
								type="button"
								onclick={() => onAdjust?.({ ...DEFAULT_ADJUST })}
								class="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
							>
								Reset
							</button>
						{/if}
					</div>
					{#each ADJUST_DIALS as dial (dial.key)}
						<label class="flex items-center gap-2 py-0.5">
							<span class="w-11 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]">
								{dial.label}
							</span>
							<input
								type="range"
								min={ADJUST_RANGE[dial.key].min}
								max={ADJUST_RANGE[dial.key].max}
								step={ADJUST_RANGE[dial.key].step}
								value={adjust[dial.key]}
								oninput={(e) =>
									onAdjust?.({
										...adjust,
										[dial.key]: Number((e.currentTarget as HTMLInputElement).value)
									})}
								aria-label={`${dial.label} adjust`}
								aria-valuetext={`${Math.round(adjust[dial.key] * 100)}%`}
								class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
							/>
							<span
								class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
							>
								{Math.round(adjust[dial.key] * 100)}%
							</span>
						</label>
					{/each}
				</div>
			{/if}
			<p class="text-[11px] leading-snug text-[var(--ui-text-muted)]">
				{hasLook
					? `${current?.label ?? 'Look'} is applied to the base media at ${percent}% — export bakes it in.`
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
						? 'bg-[var(--brand-fill)] text-white'
						: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:text-[var(--ui-text)]'}"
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
		triggerClass="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ui-text)] transition hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]"
		triggerActiveClass="bg-warm-500/15 text-[var(--brand-text)]"
	>
		{#snippet trigger()}
			<Icon name="i-lucide-sparkles" class="size-3.5" />
			Look
			{#if current && current.id !== 'none'}
				<span
					class="rounded-full bg-warm-500/20 px-1.5 text-[10px] font-extrabold text-[var(--brand-text)]"
				>
					{current.label}
				</span>
			{/if}
		{/snippet}
		{@render body()}
	</Popover>
{/if}
