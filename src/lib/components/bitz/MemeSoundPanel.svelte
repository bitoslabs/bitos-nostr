<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import MemeSharedSoundsPicker from './MemeSharedSoundsPicker.svelte';
	import MemeSoundCueList from './MemeSoundCueList.svelte';
	import MemeSoundSuggestions from './MemeSoundSuggestions.svelte';
	import type { MemeSuggestion } from '$lib/ai/suggest';
	import type { SmartResolution } from '$lib/ai/smart-templates';
	import { identity } from '$lib/nostr/identity.svelte';
	import { CUSTOM_SOUND_KEY, type MemeSfxCue, type MemeSfxId } from '$lib/meme/schema';
	import { SFX_DURATIONS, SFX_LABELS } from '$lib/meme/sound-catalog';
	import { soundIO } from '$lib/stores/meme-sound-io.svelte';
	import { sharedSoundsStore } from '$lib/stores/meme-shared-sounds.svelte';
	import { soundLibrary, type LibrarySound } from '$lib/stores/meme-sounds.svelte';

	let {
		mediaKind,
		menuId,
		animated,
		cues,
		overlayCount,
		stageSeconds,
		busy,
		timelineActive,
		includeSourceAudio = $bindable(),
		sourceAudioGain = $bindable(1),
		analyzing,
		suggestions,
		smartMatches = [],
		onApplySmartMatch,
		onOpenStudio,
		onOpenShareSound,
		onPreviewSynth,
		onStopPreview,
		onAddSynth,
		onAddCustom,
		onRemoveLibrarySound,
		onImportAudio,
		onSyncCaptions,
		onBuildSuggestions,
		onApplySuggestion,
		onSeek,
		onRemoveCue,
		selectedCueId = null,
		onSelectCue,
		onPatchCueTrim
	}: {
		mediaKind: 'image' | 'video';
		menuId: string;
		animated: boolean;
		cues: MemeSfxCue[];
		overlayCount: number;
		stageSeconds: number;
		busy: boolean;
		timelineActive: boolean;
		includeSourceAudio: boolean;
		/** Source-video level in preview and export (0–1). */
		sourceAudioGain?: number;
		analyzing: boolean;
		suggestions: MemeSuggestion[];
		smartMatches?: SmartResolution[];
		onApplySmartMatch: (match: SmartResolution) => void;
		onOpenStudio: () => void;
		onOpenShareSound: () => void;
		onPreviewSynth: (sfx: MemeSfxId, limitMs?: number, offsetMs?: number, gain?: number) => void;
		onStopPreview: () => void;
		onAddSynth: (sfx: MemeSfxId) => void;
		onAddCustom: (sound: LibrarySound) => void;
		onRemoveLibrarySound: (id: string) => void;
		onImportAudio: () => void;
		onSyncCaptions: () => void;
		onBuildSuggestions: () => void;
		onApplySuggestion: (suggestion: MemeSuggestion) => void;
		onSeek: (seconds: number) => void;
		onRemoveCue: (id: string) => void;
		selectedCueId?: string | null;
		onSelectCue: (id: string) => void;
		onPatchCueTrim: (
			id: string,
			trim: { offsetMs: number | null; durationMs: number | null }
		) => void;
	} = $props();

	/** Untrimmed length of a cue's sound — the waveform strip spans it. */
	function naturalSecFor(cue: MemeSfxCue): number {
		if (cue.sfx === CUSTOM_SOUND_KEY) {
			return soundLibrary.list.find((sound) => sound.id === cue.soundId)?.durationSec ?? 0;
		}
		return SFX_DURATIONS[cue.sfx] ?? 0;
	}

	function cueLabel(cue: MemeSfxCue): string {
		if (cue.sfx !== CUSTOM_SOUND_KEY) return SFX_LABELS[cue.sfx];
		return soundLibrary.list.find((sound) => sound.id === cue.soundId)?.label ?? 'Custom';
	}

	function cueIcon(cue: MemeSfxCue): string {
		return cue.sfx === CUSTOM_SOUND_KEY ? 'i-lucide-mic' : 'i-lucide-music-2';
	}

	function previewCue(cue: MemeSfxCue): void {
		const limitSec = cue.durationMs ? cue.durationMs / 1000 : undefined;
		// The level knob must be audible: auditioning at full gain while the
		// export applies the cue's gain makes placement feel random.
		const gain = cue.gain ?? 1;
		if (cue.sfx !== CUSTOM_SOUND_KEY) {
			onPreviewSynth(cue.sfx, cue.durationMs, cue.offsetMs, gain);
			return;
		}
		const sound = soundLibrary.list.find((item) => item.id === cue.soundId);
		if (sound) {
			onStopPreview();
			void soundIO.preview(sound, limitSec, (cue.offsetMs ?? 0) / 1000, gain);
		}
	}
</script>

<div
	class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-elevated)] px-3.5 py-3"
>
	<div class="flex flex-wrap items-center gap-1.5">
		<p
			class="mr-auto flex min-w-0 items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
		>
			<Icon name="i-lucide-audio-lines" class="size-3.5 shrink-0" />
			Sound
			{#if cues.length}
				<span
					class="rounded-full bg-warm-500/15 px-1.5 font-mono text-[10px] font-bold text-[var(--brand-text)] normal-case"
				>
					{cues.length}
				</span>
			{/if}
			{#if mediaKind === 'image' && !animated && cues.length === 0}
				<span
					class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--ui-text)] normal-case"
					title="Adding a sound cue makes this ship as a video with audio"
				>
					<Icon name="i-lucide-clapperboard" class="size-3" />
					+ sound = video
				</span>
			{/if}
		</p>
		<button
			type="button"
			disabled={busy}
			onclick={onOpenStudio}
			title="Browse, preview and add sounds at the playhead"
			class="flex items-center gap-1 rounded-full bg-[var(--brand-fill)] px-2.5 py-1 text-[11px] font-bold text-white transition hover:brightness-110 disabled:opacity-40"
		>
			<Icon name="i-lucide-music-plus" class="size-3.5" />
			Add sound
		</button>
		<button
			type="button"
			onclick={onOpenShareSound}
			class="flex items-center gap-1 rounded-full bg-primary-500/10 px-2.5 py-1 text-[11px] font-bold text-[var(--tone-info-text)] transition hover:bg-primary-500/20"
			><Icon name="i-lucide-share-2" class="size-3.5" />Share sound</button
		>
		<MemeSharedSoundsPicker
			sounds={sharedSoundsStore.list}
			loading={sharedSoundsStore.loading}
			importingId={sharedSoundsStore.importingId}
			currentPubkey={identity.current?.pk}
			onRefresh={() => void sharedSoundsStore.load()}
			onImport={(sound) => void sharedSoundsStore.import(sound)}
		/>
		{#if mediaKind === 'video'}
			<button
				type="button"
				disabled={busy}
				onclick={() => (includeSourceAudio = !includeSourceAudio)}
				aria-pressed={includeSourceAudio}
				title={includeSourceAudio
					? 'The clip’s own audio is included in the export'
					: 'The clip’s own audio is dropped — only sound cues export'}
				class="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40 {includeSourceAudio
					? 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20'
					: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:bg-[var(--ui-bg-muted)]'}"
			>
				<Icon
					name={includeSourceAudio ? 'i-lucide-volume-2' : 'i-lucide-volume-x'}
					class="size-3.5"
				/>
				Video audio {includeSourceAudio ? 'on' : 'off'}
			</button>
			<!-- The clip's own level lives with the audio controls (it used to sit in
			     the timeline toolbar, where it read as a clip action). -->
			<label
				class="flex items-center gap-1.5 rounded-full bg-[var(--ui-bg-accented)] px-2 py-1 text-[10px] font-bold text-[var(--ui-text)]"
				title="Source-video volume in preview and export — tap to mute/unmute"
			>
				<input
					aria-label="Source video volume"
					type="range"
					min="0"
					max="1"
					step="0.05"
					bind:value={sourceAudioGain}
					disabled={!includeSourceAudio || busy}
					class="h-1 w-14 accent-[var(--color-warm-500)] disabled:opacity-40"
				/>
				<button
					type="button"
					disabled={busy}
					onclick={() => (includeSourceAudio = !includeSourceAudio)}
					class="font-mono tabular-nums hover:text-[var(--ui-text)]"
				>
					{Math.round(sourceAudioGain * 100)}%
				</button>
			</label>
		{/if}
		{#if cues.length && overlayCount}
			<button
				type="button"
				onclick={onSyncCaptions}
				disabled={busy}
				title="Each caption appears with its own sound cue"
				class="flex items-center gap-1 rounded-full bg-[var(--ui-bg-accented)] px-2.5 py-1 text-[11px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/15 hover:text-[var(--brand-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-captions" class="size-3.5" />
				Sync captions
			</button>
		{/if}
		<MemeSoundSuggestions
			{busy}
			{analyzing}
			groups={suggestions}
			{smartMatches}
			onBuild={onBuildSuggestions}
			onApply={onApplySuggestion}
			onApplySmart={onApplySmartMatch}
		/>
	</div>
	<MemeSoundCueList
		{cues}
		{busy}
		{timelineActive}
		labelFor={cueLabel}
		iconFor={cueIcon}
		{onSeek}
		{selectedCueId}
		{onSelectCue}
		{onPatchCueTrim}
		{naturalSecFor}
		onPreview={previewCue}
		{onStopPreview}
		onRemove={onRemoveCue}
	/>
</div>
