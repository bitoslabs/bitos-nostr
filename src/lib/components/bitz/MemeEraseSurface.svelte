<script lang="ts">
	/**
	 * MemeEraseSurface — the pointer layer for the layer eraser brush. It sits
	 * inside the layer's own box, so pointer coordinates arrive in the box's
	 * local space (rotation/flip already applied by the parent transform) and
	 * the painted trail lines up with the image pixel-for-pixel.
	 *
	 * The stroke is committed on pointer-up; the parent converts local points
	 * to normalized image space and re-renders the cut-out.
	 */
	let {
		radius,
		onCommit
	}: {
		/** Brush radius as a fraction of the box's shorter side (0.01–0.3). */
		radius: number;
		onCommit: (stroke: { points: Array<[number, number]>; r: number }) => void;
	} = $props();

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let points = $state<Array<[number, number]>>([]);
	let pointer = $state<{ x: number; y: number } | null>(null);
	let drawing = false;

	/** Minimum movement before a point is recorded (fraction of the box). */
	const STEP = 0.004;

	function localPoint(event: PointerEvent): [number, number] {
		const el = canvasEl;
		const width = el?.clientWidth || 1;
		const height = el?.clientHeight || 1;
		return [
			Math.min(1, Math.max(0, event.offsetX / width)),
			Math.min(1, Math.max(0, event.offsetY / height))
		];
	}

	function redraw(): void {
		const el = canvasEl;
		if (!el) return;
		const width = Math.max(1, el.clientWidth);
		const height = Math.max(1, el.clientHeight);
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const pxWidth = Math.round(width * dpr);
		const pxHeight = Math.round(height * dpr);
		if (el.width !== pxWidth || el.height !== pxHeight) {
			el.width = pxWidth;
			el.height = pxHeight;
		}
		const ctx = el.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);
		const brush = Math.max(2, radius * Math.min(width, height));
		// Trail: where the stroke will cut. Warm so it reads on any photo.
		if (points.length) {
			ctx.strokeStyle = 'rgba(249, 115, 22, 0.55)';
			ctx.fillStyle = 'rgba(249, 115, 22, 0.55)';
			ctx.lineCap = 'round';
			ctx.lineJoin = 'round';
			ctx.lineWidth = brush * 2;
			if (points.length === 1) {
				const [x, y] = points[0]!;
				ctx.beginPath();
				ctx.arc(x * width, y * height, brush, 0, Math.PI * 2);
				ctx.fill();
			} else {
				ctx.beginPath();
				points.forEach(([x, y], index) => {
					if (index === 0) ctx.moveTo(x * width, y * height);
					else ctx.lineTo(x * width, y * height);
				});
				ctx.stroke();
			}
		}
		// Brush-size ring under the cursor.
		if (pointer && !drawing) {
			ctx.strokeStyle = 'rgba(255,255,255,0.85)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.arc(pointer.x, pointer.y, brush, 0, Math.PI * 2);
			ctx.stroke();
		}
	}

	$effect(() => {
		void points;
		void pointer;
		void radius;
		redraw();
	});

	function onPointerDown(event: PointerEvent): void {
		event.stopPropagation();
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		drawing = true;
		points = [localPoint(event)];
		pointer = { x: event.offsetX, y: event.offsetY };
	}

	function onPointerMove(event: PointerEvent): void {
		pointer = { x: event.offsetX, y: event.offsetY };
		if (!drawing) return;
		const next = localPoint(event);
		const last = points[points.length - 1];
		if (last && Math.hypot(next[0] - last[0], next[1] - last[1]) < STEP) return;
		points = [...points, next];
	}

	function onPointerUp(): void {
		if (!drawing) return;
		drawing = false;
		const stroke = points;
		points = [];
		if (stroke.length) onCommit({ points: stroke, r: radius });
	}
</script>

<canvas
	bind:this={canvasEl}
	data-stage-object="erase"
	class="absolute inset-0 size-full cursor-crosshair touch-none"
	aria-label="Erase brush — drag on the image to rub parts away"
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	onpointerleave={() => (pointer = null)}
	oncontextmenu={(event) => event.preventDefault()}
></canvas>
