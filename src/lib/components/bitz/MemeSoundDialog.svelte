<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import type { Snippet } from 'svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import MusicBedRow from '$lib/components/bitz/MusicBedRow.svelte';
	import { DEFAULT_BED_GAIN } from '$lib/meme/music-bed';
	import { CUSTOM_SOUND_KEY, type MemeSfxCue, type MemeSfxId } from '$lib/meme/schema';
	import {
		entryForCue,
		filterEntries,
		groupEntries,
		retimeCue,
		setCueAt,
		sortCues,
		synthEntries,
		type SoundEntry
	} from '$lib/meme/sound-catalog';

	/**
	 * Sound studio dialog: one place to browse every cue source (synth
	 * soundboard, personal library, shared sounds), preview any entry with a
	 * click, and fine-tune the cue sheet (time, gain, delete). Pure display +
	 * intent — playback and state mutations stay in MemeStudio via props so
	 * the exported meme pipeline is untouched.
	 */
	let {
		open = $bindable(false),
		cues = $bindable([]),
		labels,
		durations,
		libraryLabel,
		libraryDuration,
		librarySounds = [],
		sharedSounds = [],
		stageSeconds = 0,
		durationSec = 0,
		busy = false,
		maxCues = 16,
		waveform,
		onPreviewSynth,
		onPreviewLibrary,
		onStopPreview,
		onAddSynth,
		onAddLibrary,
		onRemoveLibrary,
		onImportAudio,
		onToggleMic,
		onPauseResumeMic,
		recording = false,
		recordingPaused = false,
		micDenied = false,
		recordingElapsedSec = 0,
		videoSources = [],
		videoSoundBusy = false,
		onAddFromVideo,
		musicSoundId = null,
		musicGain = DEFAULT_BED_GAIN,
		musicLoop = true,
		onMusicBed
	}: {
		open?: boolean;
		cues?: MemeSfxCue[];
		labels: Record<MemeSfxId, string>;
		durations: Record<MemeSfxId, number>;
		libraryLabel: (soundId: string) => string | undefined;
		libraryDuration: (soundId: string) => number | undefined;
		/** Personal library is supplied in full so sounds do not need an
		 * existing cue before they can be added in this dialog. */
		librarySounds?: { id: string; label: string; durationSec: number }[];
		sharedSounds?: { id: string; label: string; durationSec: number; soundId?: string }[];
		stageSeconds?: number;
		durationSec?: number;
		busy?: boolean;
		maxCues?: number;
		/** Optional audio-map rendering (AI-001 anchors) above the cue sheet. */
		waveform?: Snippet;
		onPreviewSynth: (sfx: MemeSfxId) => void;
		onPreviewLibrary: (soundId: string) => void;
		onStopPreview: () => void;
		onAddSynth: (sfx: MemeSfxId) => void;
		onAddLibrary: (soundId: string) => void;
		onRemoveLibrary: (soundId: string) => void;
		/** Add a device audio file to the personal library. */
		onImportAudio: () => void;
		/** Start/stop a mic capture saved to the personal library. */
		onToggleMic: (name?: string) => void;
		onPauseResumeMic: () => void;
		recording?: boolean;
		recordingPaused?: boolean;
		micDenied?: boolean;
		recordingElapsedSec?: number;
		/** Recent video bitz offered as sound sources ("use this sound"). */
		videoSources?: {
			id: string;
			label: string;
			url: string;
			fallbacks?: string[];
			thumb?: string;
		}[];
		/** True while a video-sound extraction is running. */
		videoSoundBusy?: boolean;
		/** Extract + import + cue audio from a video URL/bit. */
		onAddFromVideo?: (source: { label: string; url: string; fallbacks?: string[] }) => void;
		/** Background music (one saved sound under the whole export). */
		musicSoundId?: string | null;
		musicGain?: number;
		musicLoop?: boolean;
		onMusicBed?: (patch: { soundId?: string | null; gain?: number; loop?: boolean }) => void;
	} = $props();

	let query = $state('');
	let recordingName = $state('');
	/** Entry id currently playing (for the equalizer indicator). */
	let playingId = $state('');
	/** URL typed into the "from a video" row. */
	let videoUrl = $state('');

	// ---- pasted-URL thumbnail preview ----------------------------------------
	/** A URL only previews once it at least looks like one. */
	const URL_SHAPE_RE = /^https?:\/\/\S+\.\S+/i;
	/** Debounced mirror of `videoUrl` — the <video> element must not re-probe
	 *  the network on every keystroke. '' = nothing to preview. */
	let videoPreviewUrl = $state('');
	let videoPreviewError = $state(false);
	/** Duration from loadedmetadata; null until the browser knows. */
	let videoPreviewSec = $state<number | null>(null);

	const videoUrlShaped = $derived(URL_SHAPE_RE.test(videoUrl.trim()));
	const videoPreviewHost = $derived.by(() => {
		try {
			return new URL(videoPreviewUrl).hostname;
		} catch {
			return '';
		}
	});

	$effect(() => {
		const raw = videoUrl.trim();
		if (!open || !URL_SHAPE_RE.test(raw)) {
			videoPreviewUrl = '';
			videoPreviewError = false;
			videoPreviewSec = null;
			return;
		}
		const timer = setTimeout(() => {
			videoPreviewError = false;
			videoPreviewSec = null;
			videoPreviewUrl = raw;
		}, 450);
		return () => clearTimeout(timer);
	});

	const synth = $derived(synthEntries(labels, durations));
	const library: SoundEntry[] = $derived.by(() => {
		const seen = new SvelteMap<string, SoundEntry>();
		for (const sound of librarySounds) {
			seen.set(sound.id, {
				id: `library:${sound.id}`,
				source: 'library',
				label: sound.label,
				durationSec: sound.durationSec,
				soundId: sound.id
			});
		}
		for (const cue of cues) {
			if (cue.sfx !== CUSTOM_SOUND_KEY || !cue.soundId) continue;
			const label = libraryLabel(cue.soundId);
			if (!label) continue;
			seen.set(cue.soundId, {
				id: `library:${cue.soundId}`,
				source: 'library',
				label,
				durationSec: libraryDuration(cue.soundId) ?? 1,
				soundId: cue.soundId
			});
		}
		return [...seen.values()];
	});
	const shared: SoundEntry[] = $derived(
		sharedSounds.map((s) => ({
			id: `shared:${s.id}`,
			source: 'shared' as const,
			label: s.label,
			durationSec: s.durationSec,
			soundId: s.soundId
		}))
	);
	const groups = $derived.by(() => {
		const q = query.trim();
		if (!q) return groupEntries(synth, library, shared);
		// While searching, merge into one flat section — the user is hunting
		// by name, not browsing by shelf.
		const all = filterEntries([...synth, ...library, ...shared], q);
		return all.length ? [{ id: 'synth' as const, label: 'Results', entries: all }] : [];
	});
	const sortedCues = $derived(sortCues(cues));
	const cueFull = $derived(cues.length >= maxCues);

	// Closing the picker must also stop an in-flight or playing device preview.
	// This is especially important for long files whose decode can finish after
	// the dialog has gone away.
	$effect(() => {
		if (open) return;
		playingId = '';
		onStopPreview();
	});

	function fmt(sec: number): string {
		if (!Number.isFinite(sec) || sec < 0) return '0:00';
		const m = Math.floor(sec / 60);
		const s = Math.floor(sec % 60);
		return `${m}:${String(s).padStart(2, '0')}`;
	}

	function preview(entry: SoundEntry) {
		if (playingId === entry.id) {
			onStopPreview();
			playingId = '';
			return;
		}
		playingId = entry.id;
		window.setTimeout(
			() => {
				if (playingId === entry.id) playingId = '';
			},
			Math.max(400, entry.durationSec * 1000)
		);
		if (entry.source === 'library' || entry.source === 'shared') {
			if (entry.soundId) onPreviewLibrary(entry.soundId);
		} else if (entry.id.startsWith('synth:')) {
			onPreviewSynth(entry.id.slice(6) as MemeSfxId);
		}
	}

	function add(entry: SoundEntry) {
		if (cueFull) return;
		if ((entry.source === 'library' || entry.source === 'shared') && entry.soundId) {
			onAddLibrary(entry.soundId);
		} else if (entry.id.startsWith('synth:')) {
			onAddSynth(entry.id.slice(6) as MemeSfxId);
		}
		preview(entry);
	}

	function cueEntry(cue: MemeSfxCue): SoundEntry | null {
		return entryForCue(cue, labels, durations, libraryLabel, libraryDuration);
	}

	function nudge(cue: MemeSfxCue, deltaMs: number) {
		cues = retimeCue(cues, cue.id, deltaMs);
	}

	function capAt(cue: MemeSfxCue, atMs: number) {
		cues = setCueAt(cues, cue.id, Math.min(atMs, durationSec > 0 ? durationSec * 1000 : atMs));
	}

	function setGain(cue: MemeSfxCue, gain: number) {
		const g = Number.isFinite(gain) ? Math.min(1, Math.max(0, gain)) : cue.gain;
		cues = cues.map((c) => (c.id === cue.id ? { ...c, gain: g } : c));
	}

	function removeCue(cue: MemeSfxCue) {
		cues = cues.filter((c) => c.id !== cue.id);
	}

	/** A dead thumbnail URL reveals the clapperboard placeholder behind it. */
	function hideBrokenThumb(e: Event) {
		(e.currentTarget as HTMLElement).style.display = 'none';
	}
</script>

<Dialog bind:open title="Add sounds & cue sheet">
	<div class="flex flex-col gap-3">
		<div class="flex gap-1.5">
			<input
				type="search"
				bind:value={query}
				placeholder="Search sounds…"
				aria-label="Search sounds"
				class="h-9 min-w-0 flex-1 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[12.5px] outline-none placeholder:text-[var(--ui-text-muted)] focus:border-warm-500"
			/>
			<button
				type="button"
				disabled={busy}
				onclick={onImportAudio}
				title="Import an audio file from this device"
				class="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--ui-bg-accented)] px-2.5 text-[11px] font-bold text-[var(--ui-text)] transition hover:bg-warm-500/10 hover:text-[var(--brand-text)] disabled:opacity-40"
			>
				<Icon name="i-lucide-upload" class="size-3.5" />
				<span class="hidden sm:inline">Device</span>
			</button>
			<button
				type="button"
				disabled={busy}
				onclick={() => onToggleMic(recordingName)}
				aria-pressed={recording}
				title={recording
					? 'Stop recording and save to My sounds'
					: 'Record a sound with your microphone'}
				class="grid size-9 shrink-0 place-items-center rounded-lg transition {recording
					? 'animate-pulse bg-[var(--brand-fill)] text-white'
					: 'bg-[var(--ui-bg-accented)] text-[var(--ui-text)] hover:bg-warm-500/10 hover:text-[var(--brand-text)]'} disabled:opacity-40"
			>
				<Icon name={recording ? 'i-lucide-square' : 'i-lucide-mic'} class="size-3.5" />
			</button>
			{#if recording}
				<button
					type="button"
					disabled={busy}
					onclick={onPauseResumeMic}
					title={recordingPaused ? 'Resume recording' : 'Pause recording'}
					class="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--ui-bg-accented)] text-[var(--ui-text)] transition hover:bg-warm-500/10 hover:text-[var(--brand-text)] disabled:opacity-40"
				>
					<Icon name={recordingPaused ? 'i-lucide-play' : 'i-lucide-pause'} class="size-3.5" />
				</button>
			{/if}
		</div>
		<div class="flex items-center gap-2 rounded-lg bg-[var(--ui-bg-muted)] px-2.5 py-1.5">
			{#if recording}
				<span
					class="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-bold text-[var(--brand-text)] tabular-nums"
				>
					<span class="size-1.5 animate-pulse rounded-full bg-warm-500"></span>
					{recordingPaused ? 'PAUSED' : 'REC'}
					{fmt(recordingElapsedSec)}
				</span>
			{:else}
				<span class="shrink-0 text-[10.5px] font-bold text-[var(--ui-text-muted)]">Mic name</span>
			{/if}
			<input
				type="text"
				bind:value={recordingName}
				maxlength="40"
				disabled={recording}
				placeholder="My reaction (optional)"
				aria-label="Name for the next microphone recording"
				class="h-6 min-w-0 flex-1 bg-transparent text-[11px] font-medium outline-none placeholder:text-[var(--ui-text-muted)] disabled:opacity-60"
			/>
		</div>
		{#if micDenied && !recording}
			<p class="-mt-1 text-[10.5px] font-medium text-[var(--tone-error-text)]">
				Microphone access is blocked — allow it in your browser settings to record.
			</p>
		{/if}

		<!-- From a video (TikTok-style "use this sound"): tap a recent bitz or paste
		     any video URL — its audio lands in the library and cues at the playhead. -->
		{#if onAddFromVideo}
			<div class="rounded-xl border border-[var(--ui-border-muted)] bg-[var(--ui-bg-muted)]/60 p-2">
				<p
					class="mb-1.5 flex items-center gap-1.5 px-0.5 text-[10.5px] font-bold text-[var(--ui-text-muted)]"
				>
					<Icon name="i-lucide-disc-3" class="size-3.5 {videoSoundBusy ? 'animate-spin' : ''}" />
					Use a sound from a video — any bitz
				</p>
				{#if videoSources?.length}
					<!-- Recent bitz as thumbnail cards — pick by sight, like a feed. -->
					<div class="mb-1.5 flex scrollbar-thin gap-1.5 overflow-x-auto pb-0.5">
						{#each videoSources as source (source.id)}
							<button
								type="button"
								disabled={videoSoundBusy}
								onclick={() =>
									onAddFromVideo({
										label: source.label,
										url: source.url,
										fallbacks: source.fallbacks
									})}
								title={`Grab the audio from “${source.label}”`}
								class="group w-20 shrink-0 overflow-hidden rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] text-left transition hover:border-warm-500/60 disabled:opacity-50"
							>
								<span class="relative block h-12 w-full bg-black/20" aria-hidden="true">
									<span class="grid size-full place-items-center text-[var(--ui-text-muted)]">
										<Icon name="i-lucide-clapperboard" class="size-4" />
									</span>
									{#if source.thumb}
										<img
											src={source.thumb}
											alt=""
											loading="lazy"
											class="absolute inset-0 size-full object-cover"
											onerror={hideBrokenThumb}
										/>
									{/if}
									<span
										class="absolute right-0.5 bottom-0.5 grid size-4 place-items-center rounded bg-black/60 text-white"
									>
										<Icon name="i-lucide-music-2" class="size-2.5" />
									</span>
								</span>
								<span
									class="block w-full truncate px-1 py-0.5 text-center text-[9.5px] font-bold text-[var(--ui-text-muted)] group-hover:text-[var(--brand-text)]"
								>
									{source.label}
								</span>
							</button>
						{/each}
					</div>
				{/if}
				<div class="flex items-center gap-1">
					<input
						type="url"
						inputmode="url"
						bind:value={videoUrl}
						placeholder="https://…/video.mp4"
						aria-label="Video URL to grab audio from"
						disabled={videoSoundBusy}
						class="h-8 min-w-0 flex-1 rounded-full border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-3 text-[11.5px] outline-none placeholder:text-[var(--ui-text-muted)] focus:border-warm-500 disabled:opacity-50"
					/>
					<button
						type="button"
						disabled={videoSoundBusy || !videoUrl.trim()}
						onclick={() => {
							const url = videoUrl.trim();
							if (!url) return;
							onAddFromVideo({ label: '', url });
							videoUrl = '';
						}}
						title="Extract this video's audio into your sounds"
						class="grid size-8 shrink-0 place-items-center rounded-full bg-warm-500/12 text-[var(--brand-text)] transition hover:bg-warm-500/20 disabled:opacity-40"
					>
						<Icon
							name={videoSoundBusy ? 'i-lucide-loader-circle' : 'i-lucide-download'}
							class="size-3.5 {videoSoundBusy ? 'animate-spin' : ''}"
						/>
					</button>
				</div>
				{#if videoPreviewUrl}
					<!-- Live first-frame preview of the pasted URL. Display-only: a
					     failed preview never blocks the extract (the proxy fetch path
					     can still succeed where the <video> element cannot). -->
					<div
						class="mt-1.5 flex items-center gap-2 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] p-1.5"
					>
						<video
							src={videoPreviewUrl}
							preload="metadata"
							muted
							playsinline
							aria-hidden="true"
							class="h-12 w-20 shrink-0 rounded-md bg-black object-cover"
							onloadedmetadata={(e) => (videoPreviewSec = e.currentTarget.duration)}
							onerror={() => (videoPreviewError = true)}
						></video>
						<div class="min-w-0 flex-1">
							<p class="truncate text-[11px] font-semibold">{videoPreviewHost || 'Video'}</p>
							<p class="text-[10px] text-[var(--ui-text-muted)] tabular-nums">
								{#if videoPreviewError}
									No preview here — extraction can still work
								{:else if videoPreviewSec !== null}
									{fmt(videoPreviewSec)}{videoPreviewSec > 15
										? ' · first 15s become the sound'
										: ' of sound'}
								{:else}
									Loading preview…
								{/if}
							</p>
						</div>
					</div>
				{/if}
				<p class="mt-1 px-0.5 text-[9.5px] text-[var(--ui-text-muted)]">
					First 15s, saved to My sounds — credit the creator in your caption.
				</p>
			</div>
		{/if}

		<!-- Background music lives here because this is where the library is. -->
		{#if onMusicBed}
			<MusicBedRow soundId={musicSoundId} gain={musicGain} loop={musicLoop} onChange={onMusicBed} />
		{/if}

		<!-- Cue sheet first: what's already staged (editable in place). -->
		<div class="flex flex-col gap-3">
			{#if waveform}
				<!-- Energy/silence/peaks under the cue times (AI-001 anchors) -->
				<div>
					<p
						class="mb-1 text-[11px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						Audio map
					</p>
					{@render waveform()}
				</div>
			{/if}
			{#if sortedCues.length}
				<section aria-label="Cue sheet">
					<p
						class="mb-1 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						<Icon name="i-lucide-list-music" class="size-3.5" />
						Cue sheet · {sortedCues.length}/{maxCues}
					</p>
					<ul class="flex flex-col gap-1">
						{#each sortedCues as cue (cue.id)}
							{@const entry = cueEntry(cue)}
							<li
								class="flex items-center gap-2 rounded-lg bg-[var(--ui-bg-muted)] px-2.5 py-1.5 text-[12px]"
							>
								<button
									type="button"
									class="grid size-7 shrink-0 place-items-center rounded-full bg-warm-500/10 text-[var(--brand-text)] transition hover:bg-warm-500/20"
									aria-label={`Play ${entry?.label ?? 'cue'}`}
									onclick={() => (entry ? preview(entry) : undefined)}
								>
									<Icon name="i-lucide-play" class="size-3.5" />
								</button>
								<span class="min-w-0 flex-1">
									<span class="block truncate font-semibold">
										{entry?.label ?? 'Missing sound'}
										{#if !entry}
											<span class="text-[var(--tone-error-text)]">(deleted)</span>
										{/if}
									</span>
									<span class="text-[10.5px] text-[var(--ui-text-muted)] tabular-nums">
										@ {fmt(cue.atMs / 1000)} · {Math.round(cue.gain * 100)}% vol
									</span>
								</span>
								<span class="flex shrink-0 items-center gap-0.5">
									<button
										type="button"
										title="Earlier −0.1s"
										aria-label="Move cue earlier"
										disabled={busy}
										onclick={() => nudge(cue, -100)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-chevron-left" class="size-3.5" />
									</button>
									<button
										type="button"
										title="Later +0.1s"
										aria-label="Move cue later"
										disabled={busy}
										onclick={() => nudge(cue, 100)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-chevron-right" class="size-3.5" />
									</button>
									<button
										type="button"
										title={'Cue at playhead ' + fmt(stageSeconds)}
										aria-label="Set cue at playhead"
										disabled={busy}
										onclick={() => capAt(cue, stageSeconds * 1000)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--brand-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-crosshair" class="size-3.5" />
									</button>
									<button
										type="button"
										title="Quieter"
										aria-label="Quieter"
										disabled={busy || cue.gain <= 0}
										onclick={() => setGain(cue, cue.gain - 0.25)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-volume-1" class="size-3.5" />
									</button>
									<button
										type="button"
										title="Louder"
										aria-label="Louder"
										disabled={busy || cue.gain >= 1}
										onclick={() => setGain(cue, cue.gain + 0.25)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--ui-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-volume-2" class="size-3.5" />
									</button>
									<button
										type="button"
										aria-label={`Remove ${entry?.label ?? 'cue'}`}
										disabled={busy}
										onclick={() => removeCue(cue)}
										class="rounded-md p-1 text-[var(--ui-text-muted)] transition hover:bg-[var(--ui-bg)] hover:text-[var(--tone-error-text)] disabled:opacity-40"
									>
										<Icon name="i-lucide-trash-2" class="size-3.5" />
									</button>
								</span>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
		<!-- Catalog: browse by group or search flat. -->
		<section aria-label="Sound library">
			<p class="mb-2 text-[11px] font-semibold text-[var(--ui-text-muted)]">
				Choose a sound to add at <span class="font-mono text-[var(--brand-text)]"
					>{fmt(stageSeconds)}</span
				>
			</p>
			{#each groups as group (group.id)}
				<div class="mb-2">
					<p
						class="mb-1 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--ui-text-muted)] uppercase"
					>
						<Icon
							name={group.id === 'library'
								? 'i-lucide-library'
								: group.id === 'shared'
									? 'i-lucide-share-2'
									: 'i-lucide-audio-lines'}
							class="size-3.5"
						/>
						{group.label}
					</p>
					<ul class="grid grid-cols-2 gap-1">
						{#each group.entries as entry (entry.id)}
							<li>
								<div
									class="group flex items-center gap-1.5 rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] px-2 py-1.5 transition hover:border-warm-500/50"
								>
									<button
										type="button"
										class="grid size-7 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-warm-500/10 hover:text-[var(--brand-text)]"
										aria-label={`Preview ${entry.label}`}
										onclick={() => preview(entry)}
									>
										{#if playingId === entry.id}
											<Icon name="i-lucide-square" class="size-3.5 text-warm-500" />
										{:else}
											<Icon name="i-lucide-play" class="size-3.5" />
										{/if}
									</button>
									<button
										type="button"
										class="min-w-0 flex-1 text-left"
										disabled={cueFull}
										title={cueFull ? 'Cue cap reached' : `Add ${entry.label} at playhead`}
										onclick={() => add(entry)}
									>
										<span class="block truncate text-[12px] font-semibold">
											{entry.label}
										</span>
										<span class="block text-[10px] text-[var(--ui-text-muted)] tabular-nums">
											{entry.durationSec.toFixed(1)}s · {entry.source === 'synth'
												? 'soundboard'
												: entry.source}
										</span>
									</button>
									<button
										type="button"
										class="grid size-6 shrink-0 place-items-center rounded-full bg-warm-500/10 text-[var(--brand-text)] transition hover:bg-[var(--brand-fill)] hover:text-white disabled:opacity-30"
										disabled={cueFull}
										aria-label={`Add ${entry.label}`}
										onclick={() => add(entry)}
									>
										<Icon name="i-lucide-plus" class="size-3.5" />
									</button>
									{#if entry.source === 'library' && entry.soundId}
										<button
											type="button"
											disabled={busy}
											aria-label={`Delete ${entry.label} from My sounds`}
											title="Delete from My sounds"
											onclick={() => onRemoveLibrary(entry.soundId!)}
											class="grid size-6 shrink-0 place-items-center rounded-full text-[var(--ui-text-muted)] transition hover:bg-red-500/10 hover:text-red-500 disabled:opacity-30"
										>
											<Icon name="i-lucide-trash-2" class="size-3.5" />
										</button>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				</div>
			{:else}
				<p class="py-6 text-center text-[12px] text-[var(--ui-text-muted)]">
					No sounds match “{query}”.
				</p>
			{/each}
		</section>

		<p class="flex items-center gap-1.5 text-[10.5px] text-[var(--ui-text-muted)]">
			<Icon name="i-lucide-info" class="size-3 shrink-0" />
			Cues stage at the playhead ({fmt(stageSeconds)}) — preview anything before you commit.
		</p>
	</div>
</Dialog>
