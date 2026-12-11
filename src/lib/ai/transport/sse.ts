/**
 * Minimal Server-Sent Events reader for POST streams.
 *
 * `EventSource` cannot be used here: the AI chat endpoint needs a POST body,
 * Bearer headers and an AbortSignal. This decoder handles chunk boundaries,
 * CRLF, multi-line `data:` fields and `:` comments (the service sends
 * keep-alives that must not be surfaced as events).
 */

export interface SseFrame {
	event: string;
	data: string;
}

/** Incremental decoder — feed text chunks, get complete frames back. */
export class SseDecoder {
	private buffer = '';

	/** Append a chunk and return every frame it completed. */
	push(chunk: string): SseFrame[] {
		// Normalise line endings AFTER appending so a `\r` split across two
		// chunks still becomes a single `\r\n`.
		this.buffer = (this.buffer + chunk).replace(/\r\n/g, '\n');
		const frames: SseFrame[] = [];
		let boundary = this.buffer.indexOf('\n\n');
		while (boundary !== -1) {
			const raw = this.buffer.slice(0, boundary);
			this.buffer = this.buffer.slice(boundary + 2);
			const frame = parseFrame(raw);
			if (frame) frames.push(frame);
			boundary = this.buffer.indexOf('\n\n');
		}
		return frames;
	}

	/** Trailing frame without a blank-line terminator (some servers omit it). */
	flush(): SseFrame[] {
		const raw = this.buffer.trim();
		this.buffer = '';
		const frame = raw ? parseFrame(raw) : null;
		return frame ? [frame] : [];
	}
}

function parseFrame(raw: string): SseFrame | null {
	let event = 'message';
	const data: string[] = [];
	for (const line of raw.split('\n')) {
		if (!line || line.startsWith(':')) continue;
		const colon = line.indexOf(':');
		const field = colon === -1 ? line : line.slice(0, colon);
		let value = colon === -1 ? '' : line.slice(colon + 1);
		if (value.startsWith(' ')) value = value.slice(1);
		if (field === 'event') event = value || 'message';
		else if (field === 'data') data.push(value);
	}
	if (!data.length) return null;
	return { event, data: data.join('\n') };
}

/** Read an SSE response body into frames. */
export async function* readSse(
	stream: ReadableStream<Uint8Array>,
	signal?: AbortSignal
): AsyncGenerator<SseFrame> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	const sse = new SseDecoder();
	try {
		while (true) {
			if (signal?.aborted) return;
			const { done, value } = await reader.read();
			if (done) break;
			for (const frame of sse.push(decoder.decode(value, { stream: true }))) {
				yield frame;
			}
		}
		for (const frame of sse.push(decoder.decode())) yield frame;
		for (const frame of sse.flush()) yield frame;
	} finally {
		reader.releaseLock();
	}
}
