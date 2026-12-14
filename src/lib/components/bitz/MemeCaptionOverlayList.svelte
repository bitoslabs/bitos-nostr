<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import {
		CAPTION_ALIGNS,
		CAPTION_POSITIONS,
		DEFAULT_BAR_OPACITY,
		DEFAULT_LINE_HEIGHT,
		DEFAULT_STROKE_WIDTH,
		MAX_OVERLAY_CHARS,
		MEME_COLORS,
		MEME_FONTS,
		type MemeTextOverlay
	} from '$lib/meme/schema';
	import { MEME_FX_OPTIONS } from '$lib/meme/fx';
	import { DEFAULT_KARAOKE_COLOR, KARAOKE_COLORS, suggestedKaraokeWindow } from '$lib/meme/karaoke';
	import { CAPTION_PRESETS, captionPresetPatch } from '$lib/meme/caption-preset';
	import { parseStagePercent } from '$lib/meme/stage-nudge';

	let {
		overlays,
		selectedId = $bindable(null),
		timingId = $bindable(null),
		fxId = $bindable(null),
		mediaKind,
		timelineActive,
		busy,
		patchOverlay,
		moveOverlay,
		moveOverlayRow,
		removeOverlay,
		onAddClassic,
		onApplyStyleToAll
	}: {
		overlays: MemeTextOverlay[];
		selectedId: string | null;
		timingId: string | null;
		fxId: string | null;
		mediaKind: 'image' | 'video' | null;
		timelineActive: boolean;
		busy: boolean;
		patchOverlay: (id: string, patch: Partial<MemeTextOverlay>) => void;
		moveOverlay: (id: string, deltaY: number) => void;
		moveOverlayRow: (id: string, direction: -1 | 1) => void;
		removeOverlay: (id: string) => void;
		onAddClassic: () => void;
		onApplyStyleToAll: (id: string) => void;
	} = $props();

	function isCustomCaptionColor(color: string): boolean {
		return !(MEME_COLORS as readonly string[]).includes(color);
	}
</script>

<!-- Overlay list -->
{#if overlays.length}
	<div class="flex flex-col gap-2">
		{#each overlays as overlay, i (overlay.id)}
			<div
				class="rounded-xl border px-3 py-2.5 transition {selectedId === overlay.id
					? 'border-warm-500/50 bg-warm-500/[0.06]'
					: 'border-[var(--ui-border-muted)] bg-[var(--ui-bg-elevated)]'}"
			>
				<div class="flex items-center gap-2">
					<span
						class="grid size-6 shrink-0 place-items-center rounded-full bg-warm-500/12 font-mono text-[10px] font-bold text-[var(--brand-text)]"
					>
						{i + 1}
					</span>
					<!-- A TEXTAREA, not an input: memes are often two-line
					     ("when the / mempool clears"), and the renderer has always
					     split on \n — the old single-line input was the only thing
					     blocking a second line on desktop. Enter now inserts a
					     newline; Escape commits by blurring. -->
					<textarea
						value={overlay.text}
						maxlength={MAX_OVERLAY_CHARS}
						rows={1}
						placeholder="Caption text…"
						aria-label={`Caption ${i + 1} text`}
						disabled={busy}
						oninput={(e) => {
							const field = e.currentTarget;
							// Grow with the content (capped by the row list's scroll).
							field.style.height = 'auto';
							field.style.height = `${Math.min(field.scrollHeight, 96)}px`;
							patchOverlay(overlay.id, { text: field.value });
						}}
						onkeydown={(e) => {
							if (e.key === 'Escape') e.currentTarget.blur();
						}}
						onfocus={() => (selectedId = overlay.id)}
						class="min-w-0 flex-1 resize-none bg-transparent text-[13.5px] leading-snug font-semibold text-[var(--ui-text)] outline-none placeholder:font-normal placeholder:text-[var(--ui-text-muted)]"
					></textarea>
					<!-- Case quick-toggle, always visible: free-write (Aa) vs
					     classic ALL CAPS (AA) — one click, no selection needed. -->
					<button
						type="button"
						onclick={() => patchOverlay(overlay.id, { caps: !overlay.caps })}
						disabled={busy}
						aria-pressed={overlay.caps}
						title={overlay.caps
							? 'ALL CAPS on — click to keep your own casing'
							: 'Keeping your casing — click for ALL CAPS'}
						class="grid size-6 shrink-0 place-items-center rounded-full text-[10.5px] font-extrabold transition {overlay.caps
							? 'bg-warm-500/15 text-[var(--brand-text)]'
							: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'} disabled:opacity-40"
					>
						{overlay.caps ? 'AA' : 'Aa'}
					</button>
					{#if mediaKind === 'video'}
						<button
							type="button"
							onclick={() => moveOverlay(overlay.id, -0.05)}
							disabled={busy}
							aria-label="Move caption up"
							class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
						>
							<Icon name="i-lucide-chevron-up" class="size-3.5" />
						</button>
						<button
							type="button"
							onclick={() => moveOverlay(overlay.id, 0.05)}
							disabled={busy}
							aria-label="Move caption down"
							class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
						>
							<Icon name="i-lucide-chevron-down" class="size-3.5" />
						</button>
					{/if}
					<!-- Z-order (2+ captions): later slots paint on top. -->
					{#if overlays.length > 1}
						<button
							type="button"
							onclick={() => moveOverlayRow(overlay.id, 1)}
							disabled={busy || i === overlays.length - 1}
							aria-label={`Stack caption ${i + 1} on top`}
							title="Bring forward (paints on top)"
							class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-30"
						>
							<Icon name="i-lucide-bring-to-front" class="size-3.5" />
						</button>
						<button
							type="button"
							onclick={() => moveOverlayRow(overlay.id, -1)}
							disabled={busy || i === 0}
							aria-label={`Send caption ${i + 1} backward`}
							title="Send backward (paints behind)"
							class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-muted)] disabled:opacity-30"
						>
							<Icon name="i-lucide-send-to-back" class="size-3.5" />
						</button>
					{/if}
					<button
						type="button"
						onclick={() => removeOverlay(overlay.id)}
						disabled={busy}
						aria-label={`Remove caption ${i + 1}`}
						class="grid size-6 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--tone-error-text)]/10 hover:text-[var(--tone-error-text)] disabled:opacity-40"
					>
						<Icon name="i-lucide-x" class="size-3.5" />
					</button>
				</div>
				{#if selectedId === overlay.id}
					<div class="mt-2 flex flex-wrap items-center gap-1.5">
						<!-- Font -->
						{#each MEME_FONTS as font (font)}
							<button
								type="button"
								onclick={() => patchOverlay(overlay.id, { font })}
								disabled={busy}
								aria-pressed={overlay.font === font}
								aria-label={`Caption ${i + 1} font ${font}`}
								class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {overlay.font ===
								font
									? 'bg-[var(--brand-fill)] text-white'
									: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:text-[var(--ui-text)]'}"
							>
								{font}
							</button>
						{/each}
						<span class="mx-1 h-4 w-px bg-[var(--ui-border-muted)]"></span>
						<!-- One-tap looks. Presets carry appearance only — never x/y,
						     text or timing — so a placed caption stays placed. -->
						{#each CAPTION_PRESETS as preset (preset.id)}
							<button
								type="button"
								onclick={() => patchOverlay(overlay.id, captionPresetPatch(preset, overlay))}
								disabled={busy}
								title={preset.hint}
								aria-label={`Apply ${preset.label} style to caption ${i + 1}`}
								class="rounded-full border border-[var(--ui-border-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:border-warm-500/50 hover:text-[var(--ui-text)]"
							>
								{preset.label}
							</button>
						{/each}
						<!-- Make every other caption match this one. Placement, text and
						     timing stay per-caption; only the look travels. -->
						{#if overlays.length > 1}
							<button
								type="button"
								onclick={() => onApplyStyleToAll(overlay.id)}
								disabled={busy}
								title="Give every caption this look"
								aria-label={`Apply caption ${i + 1} look to all captions`}
								class="rounded-full bg-warm-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--brand-text)] transition hover:bg-warm-500/25"
							>
								All
							</button>
						{/if}
						<span class="mx-1 h-4 w-px bg-[var(--ui-border-muted)]"></span>
						<!-- Colors -->
						{#each MEME_COLORS as color (color)}
							<button
								type="button"
								onclick={() => patchOverlay(overlay.id, { color })}
								disabled={busy}
								aria-label={`Text color ${color}`}
								class="grid size-5 place-items-center rounded-full border border-black/20 transition hover:scale-110 {overlay.color ===
								color
									? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
									: ''}"
								style={`background:${color}`}
							></button>
						{/each}
						<!-- Custom color: any hex via the native picker; shows the
						     current color when it's outside the preset palette. -->
						<label
							class="relative grid size-5 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed transition hover:scale-110 {isCustomCaptionColor(
								overlay.color
							)
								? 'border-warm-500 ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
								: 'border-[var(--ui-border-accented)]'}"
							title="Custom text color"
							style={isCustomCaptionColor(overlay.color) ? `background:${overlay.color};` : ''}
						>
							{#if !isCustomCaptionColor(overlay.color)}
								<Icon name="i-lucide-pipette" class="size-3 text-[var(--ui-text-muted)]" />
							{/if}
							<input
								type="color"
								value={/^#[0-9a-f]{6}$/i.test(overlay.color) ? overlay.color : '#ffffff'}
								disabled={busy}
								aria-label="Custom text color"
								class="absolute inset-0 size-full cursor-pointer opacity-0"
								oninput={(e) => {
									const color = (e.currentTarget as HTMLInputElement).value;
									if (/^#[0-9a-f]{6}$/i.test(color)) patchOverlay(overlay.id, { color });
								}}
							/>
						</label>
						<span class="mx-1 h-4 w-px bg-[var(--ui-border-muted)]"></span>
						<button
							type="button"
							onclick={() => patchOverlay(overlay.id, { caps: !overlay.caps })}
							disabled={busy}
							aria-pressed={overlay.caps}
							class="rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase transition {overlay.caps
								? 'bg-warm-500/15 text-[var(--brand-text)]'
								: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							Aa
						</button>
						<button
							type="button"
							onclick={() => patchOverlay(overlay.id, { stroke: !overlay.stroke })}
							disabled={busy}
							aria-pressed={overlay.stroke}
							title="Classic outline around the letters"
							class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {overlay.stroke
								? 'bg-warm-500/15 text-[var(--brand-text)]'
								: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							Ⓞ
						</button>
						<button
							type="button"
							onclick={() => patchOverlay(overlay.id, { bar: !overlay.bar })}
							disabled={busy}
							aria-pressed={overlay.bar}
							title="Contrast bar behind the text"
							class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {overlay.bar
								? 'bg-warm-500/15 text-[var(--brand-text)]'
								: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
						>
							▬
						</button>
						<!-- Karaoke: word-by-word highlight across the caption's own
						     window — turning it on with no window assigns one, because
						     there is nothing to pace without it. -->
						{#if mediaKind === 'video'}
							<button
								type="button"
								onclick={() => {
									if (overlay.karaoke) {
										patchOverlay(overlay.id, { karaoke: false });
										return;
									}
									patchOverlay(overlay.id, {
										karaoke: true,
										...suggestedKaraokeWindow(overlay.text, overlay.startMs, overlay.endMs)
									});
								}}
								disabled={busy}
								aria-pressed={!!overlay.karaoke}
								aria-label={`Caption ${i + 1} karaoke`}
								title="Light up words one at a time as the video plays"
								class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {overlay.karaoke
									? 'bg-warm-500/15 text-[var(--brand-text)]'
									: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
							>
								K
							</button>
						{/if}
						<!-- Size slider — labelled with a readout like every other knob
						     (it was the one bare input in the row). -->
						<label class="flex w-full items-center gap-1.5">
							<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
								>Size</span
							>
							<input
								type="range"
								min="3"
								max="22"
								step="1"
								value={Math.round(overlay.size * 100)}
								oninput={(e) =>
									patchOverlay(overlay.id, {
										size: Number((e.currentTarget as HTMLInputElement).value) / 100
									})}
								disabled={busy}
								aria-label={`Caption ${i + 1} size`}
								aria-valuetext={`${Math.round(overlay.size * 100)}%`}
								class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
							/>
							<span
								class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
							>
								{Math.round(overlay.size * 100)}%
							</span>
						</label>
						<!-- Line spacing: multi-line captions were locked to 1.12×. -->
						<label class="flex w-full items-center gap-1.5">
							<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
								>Spacing</span
							>
							<input
								type="range"
								min="0.85"
								max="1.8"
								step="0.02"
								value={overlay.lineHeight ?? DEFAULT_LINE_HEIGHT}
								oninput={(e) =>
									patchOverlay(overlay.id, {
										lineHeight: Number((e.currentTarget as HTMLInputElement).value)
									})}
								disabled={busy}
								aria-label={`Caption ${i + 1} line spacing`}
								aria-valuetext={`${(overlay.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2)}×`}
								class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
							/>
							<span
								class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
							>
								{(overlay.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2)}×
							</span>
						</label>
						<!-- Alignment: canvas textAlign semantics, so `x` is the anchor
						     the preview and the export share (was centre-only). -->
						<div
							class="flex items-center gap-0.5"
							role="group"
							aria-label={`Caption ${i + 1} alignment`}
						>
							{#each CAPTION_ALIGNS as value (value)}
								<button
									type="button"
									onclick={() => patchOverlay(overlay.id, { align: value })}
									disabled={busy}
									aria-pressed={(overlay.align ?? 'center') === value}
									aria-label={`Align ${value}`}
									title={`Align ${value}`}
									class="grid size-6 place-items-center rounded-full transition {(overlay.align ??
										'center') === value
										? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
										: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-muted)] hover:text-[var(--ui-text)]'}"
								>
									<Icon name={`i-lucide-align-${value}`} class="size-3.5" />
								</button>
							{/each}
						</div>
						<!-- Strength knobs, only while their feature is on: the outline
						     width and the bar opacity used to be hard-coded. -->
						{#if overlay.stroke}
							<label class="flex w-full items-center gap-1.5">
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Outline</span
								>
								<input
									type="range"
									min="0"
									max="0.2"
									step="0.01"
									value={overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH}
									oninput={(e) =>
										patchOverlay(overlay.id, {
											strokeWidth: Number((e.currentTarget as HTMLInputElement).value)
										})}
									disabled={busy}
									aria-label={`Caption ${i + 1} outline width`}
									aria-valuetext={`${Math.round((overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH) * 500)}%`}
									class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
								/>
								<span
									class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
								>
									{Math.round((overlay.strokeWidth ?? DEFAULT_STROKE_WIDTH) * 500)}%
								</span>
							</label>
							<div
								class="flex w-full items-center gap-1"
								role="group"
								aria-label={`Caption ${i + 1} outline colour`}
							>
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Edge</span
								>
								<button
									type="button"
									onclick={() => patchOverlay(overlay.id, { strokeColor: undefined })}
									disabled={busy}
									aria-pressed={!overlay.strokeColor}
									class="rounded-full px-1.5 py-0.5 text-[9px] font-bold transition {!overlay.strokeColor
										? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
										: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}">Auto</button
								>
								{#each MEME_COLORS as color (color)}
									<button
										type="button"
										onclick={() => patchOverlay(overlay.id, { strokeColor: color })}
										disabled={busy}
										aria-pressed={overlay.strokeColor === color}
										aria-label={`outline colour ${color}`}
										class="size-4 rounded-full border border-black/20 transition hover:scale-110 {overlay.strokeColor ===
										color
											? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
											: ''}"
										style={`background:${color}`}
									></button>
								{/each}
							</div>
						{/if}
						{#if overlay.bar}
							<label class="flex w-full items-center gap-1.5">
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Bar</span
								>
								<input
									type="range"
									min="0.1"
									max="1"
									step="0.05"
									value={overlay.barOpacity ?? DEFAULT_BAR_OPACITY}
									oninput={(e) =>
										patchOverlay(overlay.id, {
											barOpacity: Number((e.currentTarget as HTMLInputElement).value)
										})}
									disabled={busy}
									aria-label={`Caption ${i + 1} bar opacity`}
									aria-valuetext={`${Math.round((overlay.barOpacity ?? DEFAULT_BAR_OPACITY) * 100)}%`}
									class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
								/>
								<span
									class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
								>
									{Math.round((overlay.barOpacity ?? DEFAULT_BAR_OPACITY) * 100)}%
								</span>
							</label>
							<div
								class="flex w-full items-center gap-1"
								role="group"
								aria-label={`Caption ${i + 1} bar colour`}
							>
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Fill</span
								>
								<button
									type="button"
									onclick={() => patchOverlay(overlay.id, { barColor: undefined })}
									disabled={busy}
									aria-pressed={!overlay.barColor}
									class="rounded-full px-1.5 py-0.5 text-[9px] font-bold transition {!overlay.barColor
										? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
										: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}">Auto</button
								>
								{#each MEME_COLORS as color (color)}
									<button
										type="button"
										onclick={() => patchOverlay(overlay.id, { barColor: color })}
										disabled={busy}
										aria-pressed={overlay.barColor === color}
										aria-label={`bar colour ${color}`}
										class="size-4 rounded-full border border-black/20 transition hover:scale-110 {overlay.barColor ===
										color
											? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
											: ''}"
										style={`background:${color}`}
									></button>
								{/each}
							</div>
							<!-- Hug the text or span the frame. -->
							<div
								class="flex w-full items-center gap-1"
								role="group"
								aria-label={`Caption ${i + 1} bar width`}
							>
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Width</span
								>
								{#each [{ id: false, label: 'Hug text' }, { id: true, label: 'Full width' }] as option (option.label)}
									<button
										type="button"
										onclick={() => patchOverlay(overlay.id, { barFull: option.id })}
										disabled={busy}
										aria-pressed={!!overlay.barFull === option.id}
										class="flex-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition {!!overlay.barFull ===
										option.id
											? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
											: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)]'}"
									>
										{option.label}
									</button>
								{/each}
							</div>
						{/if}
						<!-- Karaoke highlight colour. The pacing is derived from the
						     window, so once it is off (or the window cleared) the row
						     says why nothing is lighting up. -->
						{#if overlay.karaoke}
							<div
								class="flex w-full items-center gap-1.5"
								role="group"
								aria-label={`Caption ${i + 1} karaoke highlight`}
							>
								<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
									>Sung</span
								>
								{#each KARAOKE_COLORS as color (color)}
									<button
										type="button"
										onclick={() => patchOverlay(overlay.id, { karaokeColor: color })}
										disabled={busy}
										aria-pressed={(overlay.karaokeColor ?? DEFAULT_KARAOKE_COLOR) === color}
										aria-label={`Karaoke highlight ${color}`}
										class="size-4 rounded-full border border-black/20 transition hover:scale-110 {(overlay.karaokeColor ??
											DEFAULT_KARAOKE_COLOR) === color
											? 'ring-2 ring-warm-500 ring-offset-1 ring-offset-[var(--ui-bg-muted)]'
											: ''}"
										style={`background:${color}`}
									></button>
								{/each}
								<span class="ml-auto text-[9px] font-semibold text-[var(--ui-text-muted)]">
									{overlay.startMs === undefined ? 'set a time window' : 'paced to window'}
								</span>
							</div>
						{/if}
						<!-- Position presets: the three places a meme caption actually
						     lives. Dragging still does the fine work; these are the
						     one-tap starts (the audit found only free drag). -->
						<div
							class="flex w-full items-center gap-1"
							role="group"
							aria-label={`Caption ${i + 1} position`}
						>
							{#each CAPTION_POSITIONS as preset (preset.id)}
								<button
									type="button"
									onclick={() => patchOverlay(overlay.id, { y: preset.y })}
									disabled={busy}
									aria-pressed={Math.abs(overlay.y - preset.y) < 0.04}
									class="flex-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition {Math.abs(
										overlay.y - preset.y
									) < 0.04
										? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
										: 'text-[var(--ui-text)] hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)]'}"
								>
									{preset.label}
								</button>
							{/each}
							<!-- Exact placement: the presets cover the three usual slots,
							     these cover "put it at 42% and leave it there". Percent
							     input is clamped, junk keeps the current value. -->
							<label
								class="ml-1 flex items-center gap-0.5 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
							>
								X
								<input
									type="number"
									min="0"
									max="100"
									step="1"
									value={Math.round(overlay.x * 100)}
									onchange={(e) => {
										const next = parseStagePercent(e.currentTarget.value, overlay.x);
										patchOverlay(overlay.id, { x: next });
										// Echo the model back: a clamped "150" must read 100 and
										// junk must restore the real value instead of a blank box.
										e.currentTarget.value = String(Math.round(next * 100));
									}}
									disabled={busy}
									aria-label={`Caption ${i + 1} x position`}
									class="w-10 rounded-md border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-1 py-0.5 text-center font-mono text-[10px] tabular-nums"
								/>
							</label>
							<label
								class="flex items-center gap-0.5 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
							>
								Y
								<input
									type="number"
									min="0"
									max="100"
									step="1"
									value={Math.round(overlay.y * 100)}
									onchange={(e) => {
										const next = parseStagePercent(e.currentTarget.value, overlay.y);
										patchOverlay(overlay.id, { y: next });
										e.currentTarget.value = String(Math.round(next * 100));
									}}
									disabled={busy}
									aria-label={`Caption ${i + 1} y position`}
									class="w-10 rounded-md border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-1 py-0.5 text-center font-mono text-[10px] tabular-nums"
								/>
							</label>
						</div>
						<!-- Static rotation: the same anchor (block centre) the canvas
						     and the DOM stage rotate around, so WYSIWYG holds. -->
						<div
							class="flex w-full items-center gap-1.5"
							role="group"
							aria-label={`Caption ${i + 1} rotation`}
						>
							<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
								>Rotate</span
							>
							<input
								type="range"
								min="-180"
								max="180"
								step="1"
								value={overlay.rotation ?? 0}
								oninput={(e) =>
									patchOverlay(overlay.id, { rotation: Number(e.currentTarget.value) })}
								disabled={busy}
								aria-label={`Caption ${i + 1} rotation degrees`}
								aria-valuetext={`${overlay.rotation ?? 0}°`}
								class="h-1.5 min-w-10 flex-1 accent-[var(--color-warm-500)]"
							/>
							<span
								class="w-8 shrink-0 text-right font-mono text-[9.5px] text-[var(--ui-text-muted)] tabular-nums"
							>
								{overlay.rotation ?? 0}°
							</span>
							{#if overlay.rotation}
								<button
									type="button"
									onclick={() => patchOverlay(overlay.id, { rotation: 0 })}
									disabled={busy}
									aria-label={`Reset caption ${i + 1} rotation`}
									class="grid size-5 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)]"
								>
									<Icon name="i-lucide-rotate-ccw" class="size-3" />
								</button>
							{/if}
						</div>
						<!-- Mirror: novelty lettering, same pivot as the rotation. -->
						<div
							class="flex w-full items-center gap-1"
							role="group"
							aria-label={`Caption ${i + 1} mirror`}
						>
							<span class="w-14 shrink-0 text-[9.5px] font-bold text-[var(--ui-text-muted)]"
								>Mirror</span
							>
							<button
								type="button"
								onclick={() => patchOverlay(overlay.id, { flipH: !overlay.flipH })}
								disabled={busy}
								aria-pressed={!!overlay.flipH}
								class="flex flex-1 items-center justify-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition {overlay.flipH
									? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
									: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)]'}"
							>
								<Icon name="i-lucide-flip-horizontal" class="size-3" /> Horizontal
							</button>
							<button
								type="button"
								onclick={() => patchOverlay(overlay.id, { flipV: !overlay.flipV })}
								disabled={busy}
								aria-pressed={!!overlay.flipV}
								class="flex flex-1 items-center justify-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition {overlay.flipV
									? 'bg-warm-500/15 text-[var(--ui-text)] ring-1 ring-warm-500/50'
									: 'text-[var(--ui-text-muted)] hover:bg-[var(--ui-bg-accented)] hover:text-[var(--ui-text)]'}"
							>
								<Icon name="i-lucide-flip-vertical" class="size-3" /> Vertical
							</button>
						</div>
						{#if timelineActive}
							<button
								type="button"
								onclick={() => (fxId = fxId === overlay.id ? null : overlay.id)}
								disabled={busy}
								aria-expanded={fxId === overlay.id}
								title="Motion effect — pop, fade, shake or spin, baked into the export"
								class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {fxId ===
									overlay.id ||
								(overlay.fx && overlay.fx !== 'none')
									? 'bg-primary-500/10 text-[var(--ui-link)]'
									: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
							>
								<Icon name="i-lucide-wand-sparkles" class="size-3" />
								{overlay.fx && overlay.fx !== 'none' ? overlay.fx : 'fx'}
							</button>
						{/if}
						{#if timelineActive && fxId === overlay.id}
							<div
								class="mt-2 flex flex-wrap items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] px-2 py-1.5"
							>
								{#each MEME_FX_OPTIONS as opt (opt.id)}
									<button
										type="button"
										onclick={() => {
											patchOverlay(overlay.id, { fx: opt.id });
											fxId = null;
										}}
										aria-pressed={(overlay.fx ?? 'none') === opt.id}
										title={opt.hint}
										class="rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {(overlay.fx ??
											'none') === opt.id
											? 'bg-[var(--accent-fill)] text-white'
											: 'bg-[var(--ui-bg)] text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						{/if}
						{#if mediaKind === 'video'}
							<button
								type="button"
								onclick={() => (timingId = timingId === overlay.id ? null : overlay.id)}
								disabled={busy}
								aria-expanded={timingId === overlay.id}
								title="Show this caption only during part of the video"
								class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition {timingId ===
									overlay.id ||
								overlay.startMs !== undefined ||
								overlay.endMs !== undefined
									? 'bg-warm-500/15 text-[var(--brand-text)]'
									: 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'}"
							>
								<Icon name="i-lucide-timer" class="size-3" />
								{overlay.startMs !== undefined || overlay.endMs !== undefined
									? `${((overlay.startMs ?? 0) / 1000).toFixed(1)}–${overlay.endMs !== undefined ? (overlay.endMs / 1000).toFixed(1) : '∞'}s`
									: 'always'}
							</button>
						{/if}
						{#if mediaKind === 'video' && timingId === overlay.id}
							<div
								class="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--ui-bg-accented)] px-2.5 py-2"
							>
								<label
									class="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
								>
									Show from
									<input
										type="number"
										min="0"
										step="0.1"
										value={((overlay.startMs ?? 0) / 1000).toFixed(1)}
										oninput={(e) => {
											const seconds = Number((e.currentTarget as HTMLInputElement).value);
											patchOverlay(overlay.id, {
												startMs:
													Number.isFinite(seconds) && seconds > 0
														? Math.round(seconds * 1000)
														: undefined
											});
										}}
										class="w-16 rounded-md border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-1.5 py-0.5 text-center font-mono text-[11px] tabular-nums"
									/>
									s
								</label>
								<label
									class="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
								>
									until
									<input
										type="number"
										min="0"
										step="0.1"
										value={overlay.endMs !== undefined ? (overlay.endMs / 1000).toFixed(1) : ''}
										placeholder="end"
										oninput={(e) => {
											const raw = (e.currentTarget as HTMLInputElement).value;
											const seconds = Number(raw);
											patchOverlay(overlay.id, {
												endMs:
													raw !== '' && Number.isFinite(seconds) && seconds > 0
														? Math.round(seconds * 1000)
														: undefined
											});
										}}
										class="w-16 rounded-md border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-1.5 py-0.5 text-center font-mono text-[11px] tabular-nums"
									/>
									s
								</label>
								<button
									type="button"
									onclick={() =>
										patchOverlay(overlay.id, {
											startMs: undefined,
											endMs: undefined
										})}
									class="ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold text-[var(--ui-text-muted)] transition hover:text-[var(--ui-text)]"
								>
									Always visible
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
{:else}
	<button
		type="button"
		onclick={onAddClassic}
		disabled={busy}
		class="flex items-center gap-2 rounded-xl border-2 border-dashed border-[var(--ui-border-accented)] px-3.5 py-3 text-left transition hover:border-warm-500/60 hover:bg-[var(--ui-bg-muted)] disabled:opacity-40"
	>
		<Icon name="i-lucide-letter-text" class="size-5 shrink-0 text-warm-500" />
		<span>
			<span class="block text-[13px] font-bold text-[var(--ui-text)]">Add captions</span>
			<span class="block text-[11px] text-[var(--ui-text-muted)]">
				Start with the classic top/bottom template or add your own
			</span>
		</span>
	</button>
{/if}
