<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import { buildCueMixBuffer } from '$lib/meme/cue-mix';
	import { CUSTOM_SOUND_KEY, type MemeSfxCue } from '$lib/meme/schema';
	import {
		defaultZoomWindow,
		panWindow,
		peaksFromSamples,
		zoomWindowAt,
		type PeakSet,
		type TimeWindow
	} from '$lib/meme/waveform';
	import { libraryDecodeSound } from '$lib/meme/suggestion-audio';

	/**
	 * CueTrimWaveform — the selected cue's audio as a waveform with IN and OUT
	 * handles. `offsetMs` starts playback inside the sound, `durationMs` is the
	 * play length; both are the exact values the mixer honors, so preview =
	 * export.
	 */
	let {
		cue,
		naturalSec,
		busy = false,
		tone = 'app',
		onTrim
	}: {
		cue: MemeSfxCue;
		/** Untrimmed length of the sound (synth recipe or library file). */
		naturalSec: number;
		busy?: boolean;
		/** 'dark' matches the mobile editor's black sheets. */
		tone?: 'app' | 'dark';
		/** New trim: null clears that side (offset → 0, duration → natural). */
		onTrim: (trim: { offsetMs: number | null; durationMs: number | null }) => void;
	} = $props();

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let peaks = $state<PeakSet | null>(null);
	let loading = $state(false);
	let failed = $state(false);

	const inSec = $derived(Math.max(0, Math.min(naturalSec, (cue.offsetMs ?? 0) / 1000)));
	const outSec = $derived(
		Math.max(
			inSec,
			Math.min(naturalSec, inSec + (cue.durationMs ? cue.durationMs / 1000 : naturalSec - inSec))
		)
	);
	/** Zoom focuses the strip on the trim window (long sounds need the detail). */
	let zoomed = $state(false);
	/** A window the user panned/zoomed by hand. While set it wins over the
	 *  trim-following fit, so trimming inside a panned window never jumps. */
	let pinnedView = $state<TimeWindow | null>(null);
	/** View frozen for the duration of a handle drag — the window follows the
	 *  trim, so a live view would slide the scale under the pointer. */
	let frozenView = $state<TimeWindow | null>(null);
	/** True while the pointer is panning the zoomed strip (cursor feedback). */
	let panning = $state(false);
	const fitView = $derived<TimeWindow>(
		zoomed ? defaultZoomWindow(naturalSec, inSec, outSec) : { start: 0, end: naturalSec }
	);
	const view = $derived<TimeWindow>(zoomed && pinnedView ? pinnedView : fitView);
	const activeView = $derived(frozenView ?? view);
	const viewSpan = $derived(Math.max(0.001, activeView.end - activeView.start));
	const inFraction = $derived(Math.min(1, Math.max(0, (inSec - activeView.start) / viewSpan)));
	const outFraction = $derived(Math.min(1, Math.max(0, (outSec - activeView.start) / viewSpan)));

	/** Render the single cue (untrimmed) through the same mixer as export. */
	$effect(() => {
		void cue.id;
		void cue.sfx;
		void cue.soundId;
		void naturalSec;
		let cancelled = false;
		peaks = null;
		failed = false;
		// A different sound means the old pan/zoom window means nothing.
		pinnedView = null;
		if (!(naturalSec > 0.05)) return;
		const OfflineCtor =
			typeof window !== 'undefined'
				? (window.OfflineAudioContext ??
					(window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
						.webkitOfflineAudioContext)
				: undefined;
		if (!OfflineCtor) {
			failed = true;
			return;
		}
		loading = true;
		const single: MemeSfxCue = { ...cue, atMs: 0, durationMs: undefined, offsetMs: undefined };
		void buildCueMixBuffer([single], naturalSec, {
			offlineCtor: OfflineCtor,
			decodeSound: libraryDecodeSound
		})
			.then((buffer) => {
				if (cancelled || !buffer) {
					failed = !buffer;
					return;
				}
				const samples = buffer.getChannelData(0);
				// The mixer appends a 250ms tail — clamp the strip to the sound.
				const limit = Math.min(samples.length, Math.round(naturalSec * buffer.sampleRate));
				peaks = peaksFromSamples(samples.subarray(0, limit), buffer.sampleRate, 512);
			})
			.catch(() => {
				if (!cancelled) failed = true;
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	/** Draw peaks + the trimmed-out sides + both handles. */
	$effect(() => {
		const canvas = canvasEl;
		const data = peaks;
		void inFraction;
		void outFraction;
		if (!canvas) return;
		const parent = canvas.parentElement;
		const width = Math.max(80, parent?.clientWidth ?? 240);
		const height = 40;
		const dpr = window.devicePixelRatio || 1;
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.scale(dpr, dpr);
		ctx.clearRect(0, 0, width, height);
		const css = getComputedStyle(canvas);
		const warm = css.getPropertyValue('--color-warm-500') || '#f97316';
		const dim = css.getPropertyValue('--ui-text-muted') || '#9ca3af';
		const mid = height / 2;
		const inX = width * inFraction;
		const outX = width * outFraction;
		// Trimmed-away sides stay dim so the played window reads at a glance.
		ctx.fillStyle = 'rgba(127,127,127,0.10)';
		ctx.fillRect(0, 0, inX, height);
		ctx.fillRect(outX, 0, width - outX, height);
		if (data && data.peaks.length && viewSpan > 0) {
			ctx.strokeStyle = warm;
			ctx.lineWidth = 1;
			ctx.globalAlpha = 0.95;
			ctx.beginPath();
			// One column per pixel: max of the buckets covered by the column, so
			// zooming into a slice keeps transient detail instead of stretching
			// a handful of full-length buckets.
			const bucketSec = naturalSec / data.peaks.length;
			for (let px = 0; px < width; px++) {
				const secA = activeView.start + (px / width) * viewSpan;
				const secB = activeView.start + ((px + 1) / width) * viewSpan;
				const b0 = Math.max(0, Math.floor(secA / bucketSec));
				const b1 = Math.min(data.peaks.length - 1, Math.floor(secB / bucketSec));
				let peak = 0;
				for (let b = b0; b <= b1; b++) peak = Math.max(peak, data.peaks[b]!);
				const amp = Math.max(1, peak * (height / 2 - 2));
				ctx.moveTo(px + 0.5, mid - amp);
				ctx.lineTo(px + 0.5, mid + amp);
			}
			ctx.stroke();
			ctx.globalAlpha = 1;
		} else {
			ctx.strokeStyle = dim;
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(0, mid);
			ctx.lineTo(width, mid);
			ctx.stroke();
		}
		ctx.fillStyle = warm;
		ctx.fillRect(Math.max(0, inX - 0.75), 0, 1.5, height);
		ctx.fillRect(Math.min(width - 1.5, outX - 0.75), 0, 1.5, height);
	});

	/** Which edge is closer to the pointer (in vs out). */
	function handleAt(clientX: number): 'in' | 'out' {
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect) return 'out';
		const fraction = (clientX - rect.left) / rect.width;
		return Math.abs(fraction - inFraction) < Math.abs(fraction - outFraction) ? 'in' : 'out';
	}

	function secFromClientX(clientX: number): number {
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect || !(naturalSec > 0)) return 0;
		const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
		return activeView.start + fraction * viewSpan;
	}

	const MIN_SEC = 0.06;

	function applyIn(nextIn: number): void {
		const inPoint = Math.min(Math.max(0, nextIn), outSec - MIN_SEC);
		const play = outSec - inPoint;
		onTrim({
			offsetMs: inPoint > 0.005 ? Math.round(inPoint * 1000) : null,
			durationMs: outSec >= naturalSec - 0.005 ? null : Math.max(60, Math.round(play * 1000))
		});
	}

	function applyOut(nextOut: number): void {
		const outPoint = Math.max(Math.min(naturalSec, nextOut), inSec + MIN_SEC);
		const play = outPoint - inSec;
		onTrim({
			offsetMs: inSec > 0.005 ? Math.round(inSec * 1000) : null,
			durationMs: outPoint >= naturalSec - 0.005 ? null : Math.max(60, Math.round(play * 1000))
		});
	}

	let dragging: 'in' | 'out' | null = null;
	/** Active pan gesture: pointer origin + the window it started from (so the
	 *  shift accumulates from a fixed anchor instead of compounding). */
	let panDrag: { startX: number; view: TimeWindow } | null = null;
	const HANDLE_HIT_PX = 14;

	function onPointerDown(event: PointerEvent): void {
		if (busy) return;
		const rect = canvasEl?.getBoundingClientRect();
		if (!rect?.width) return;
		const px = event.clientX - rect.left;
		const inPx = rect.width * inFraction;
		const outPx = rect.width * outFraction;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		if (Math.abs(px - inPx) <= HANDLE_HIT_PX) {
			dragging = 'in';
		} else if (Math.abs(px - outPx) <= HANDLE_HIT_PX) {
			dragging = 'out';
		} else if (zoomed) {
			// The body of a zoomed strip pans; the edges still trim.
			panDrag = { startX: event.clientX, view: { ...activeView } };
			panning = true;
			return;
		} else {
			dragging = handleAt(event.clientX);
		}
		frozenView = { ...view };
		const sec = secFromClientX(event.clientX);
		if (dragging === 'in') applyIn(sec);
		else applyOut(sec);
	}
	function onPointerMove(event: PointerEvent): void {
		if (busy) return;
		if (panDrag) {
			const rect = canvasEl?.getBoundingClientRect();
			if (!rect?.width) return;
			const span = panDrag.view.end - panDrag.view.start;
			// Drag the audio left to look further right, like a scroll surface.
			const delta = -((event.clientX - panDrag.startX) / rect.width) * span;
			pinnedView = panWindow(panDrag.view, delta, naturalSec);
			return;
		}
		if (!dragging) return;
		const sec = secFromClientX(event.clientX);
		if (dragging === 'in') applyIn(sec);
		else applyOut(sec);
	}
	function onPointerUp(): void {
		dragging = null;
		panDrag = null;
		panning = false;
		frozenView = null;
	}

	function toggleZoom(): void {
		zoomed = !zoomed;
		pinnedView = null;
	}

	/** Wheel: pan the zoomed strip; ⌘/ctrl-wheel (or trackpad pinch) zooms at
	 *  the cursor. Attached manually so `preventDefault` is allowed. */
	$effect(() => {
		const canvas = canvasEl;
		if (!canvas) return;
		const onWheel = (event: WheelEvent) => {
			if (busy || !(naturalSec > 0)) return;
			const rect = canvas.getBoundingClientRect();
			if (!rect.width) return;
			if (event.ctrlKey || event.metaKey) {
				event.preventDefault();
				zoomed = true;
				const factor = Math.min(2, Math.max(0.5, Math.exp(event.deltaY * 0.01)));
				pinnedView = zoomWindowAt(view, secFromClientX(event.clientX), factor, naturalSec);
				return;
			}
			if (!zoomed) return;
			const deltaPx = event.deltaX !== 0 ? event.deltaX : event.deltaY;
			if (!deltaPx) return;
			event.preventDefault();
			pinnedView = panWindow(activeView, (deltaPx / rect.width) * viewSpan, naturalSec);
		};
		canvas.addEventListener('wheel', onWheel, { passive: false });
		return () => canvas.removeEventListener('wheel', onWheel);
	});

	function resetTrim(): void {
		onTrim({ offsetMs: null, durationMs: null });
	}

	const sourceLabel = $derived(cue.sfx === CUSTOM_SOUND_KEY ? 'Your file' : 'Synth recipe');
	const dark = $derived(tone === 'dark');
	const shellClass = $derived(
		dark
			? 'rounded-lg border border-white/12 bg-black/30 p-2'
			: 'rounded-lg border border-[var(--ui-border-muted)] bg-[var(--ui-bg)] p-2'
	);
	const labelClass = $derived(dark ? 'text-white/50' : 'text-[var(--ui-text-muted)]');
	const readoutClass = $derived(dark ? 'text-white/60' : 'text-[var(--ui-text-muted)]');
	const hintClass = $derived(dark ? 'text-white/40' : 'text-[var(--ui-text-muted)]');
	const canvasClass = $derived(dark ? 'bg-black/40' : 'bg-[var(--ui-bg-muted)]');
	const cursorClass = $derived(
		panning ? 'cursor-grabbing' : zoomed ? 'cursor-grab' : 'cursor-ew-resize'
	);
</script>

<div class={shellClass}>
	<div class="mb-1 flex items-center gap-1.5">
		<Icon name="i-lucide-audio-lines" class="size-3.5 shrink-0 text-warm-500" />
		<span class="text-[10px] font-bold tracking-wider uppercase {labelClass}"> Trim sound </span>
		<span class="ml-auto font-mono text-[10px] font-bold tabular-nums {readoutClass}">
			{inSec.toFixed(2)}–{outSec.toFixed(2)}s / {naturalSec.toFixed(2)}s
		</span>
		{#if naturalSec > 4}
			<button
				type="button"
				onclick={toggleZoom}
				aria-pressed={zoomed}
				title={zoomed ? 'Show the whole sound' : 'Zoom into the trim — scroll to pan'}
				class="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold transition {dark
					? 'bg-white/10 text-white/70'
					: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'} hover:text-[var(--brand-text)]"
			>
				{zoomed ? 'All' : 'Zoom'}
			</button>
		{/if}
		{#if cue.offsetMs || cue.durationMs}
			<button
				type="button"
				onclick={resetTrim}
				disabled={busy}
				title="Play the whole sound again"
				class="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold transition hover:text-[var(--brand-text)] disabled:opacity-40 {dark
					? 'bg-white/10 text-white/70'
					: 'bg-[var(--ui-bg-muted)] text-[var(--ui-text-muted)]'}"
			>
				Full
			</button>
		{/if}
	</div>
	<div class="relative">
		<canvas
			bind:this={canvasEl}
			role="slider"
			tabindex="0"
			aria-label="Cue in and out points"
			aria-valuemin="0"
			aria-valuemax={Math.round(naturalSec * 1000)}
			aria-valuenow={Math.round(outSec * 1000)}
			aria-valuetext={`${inSec.toFixed(2)} to ${outSec.toFixed(2)} of ${naturalSec.toFixed(2)} seconds`}
			class="block w-full {cursorClass} touch-none rounded {canvasClass}"
			onpointerdown={onPointerDown}
			onpointermove={onPointerMove}
			onpointerup={onPointerUp}
			onpointercancel={onPointerUp}
			ondblclick={resetTrim}
			onkeydown={(event) => {
				if (event.key === 'ArrowLeft') {
					event.preventDefault();
					if (zoomed && event.shiftKey) {
						pinnedView = panWindow(activeView, -viewSpan * 0.1, naturalSec);
						return;
					}
					applyOut(outSec - 0.1);
				} else if (event.key === 'ArrowRight') {
					event.preventDefault();
					if (zoomed && event.shiftKey) {
						pinnedView = panWindow(activeView, viewSpan * 0.1, naturalSec);
						return;
					}
					applyOut(outSec + 0.1);
				}
			}}
		></canvas>
		{#if loading && !peaks}
			<span class="absolute inset-0 grid place-items-center">
				<Icon
					name="i-lucide-loader-circle"
					class="size-3.5 animate-spin {dark ? 'text-white/40' : 'text-[var(--ui-text-muted)]'}"
				/>
			</span>
		{/if}
	</div>
	<p class="mt-1 flex items-center gap-1 text-[9.5px] leading-snug {hintClass}">
		{#if failed}
			Preview unavailable — drag the edges to trim; the cut applies to the export.
		{:else if zoomed}
			{sourceLabel} · drag the strip to pan, scroll to move, ⌘-scroll to zoom. Edges trim.
		{:else}
			{sourceLabel} · drag either edge to trim in/out. Double-click resets.
		{/if}
	</p>
</div>
