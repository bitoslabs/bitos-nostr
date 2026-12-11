import { describe, expect, it } from 'vitest';
import { SseDecoder, readSse, type SseFrame } from './sse';

function framesOf(chunks: string[]): SseFrame[] {
	const decoder = new SseDecoder();
	const frames = chunks.flatMap((chunk) => decoder.push(chunk));
	return [...frames, ...decoder.flush()];
}

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		}
	});
}

describe('SseDecoder', () => {
	it('parses one event per frame', () => {
		expect(framesOf(['event: delta\ndata: {"text":"hi"}\n\n'])).toEqual([
			{ event: 'delta', data: '{"text":"hi"}' }
		]);
	});

	it('survives a frame split across chunks, including mid-line', () => {
		expect(framesOf(['event: del', 'ta\ndata: {"te', 'xt":"hi"}\n\n'])).toEqual([
			{ event: 'delta', data: '{"text":"hi"}' }
		]);
	});

	it('normalises CRLF split across chunks', () => {
		expect(framesOf(['event: delta\r', '\ndata: a\r\n\r\n'])).toEqual([
			{ event: 'delta', data: 'a' }
		]);
	});

	it('joins multi-line data and ignores comments/keep-alives', () => {
		expect(framesOf([': ping\n\nevent: usage\ndata: line1\ndata: line2\n\n'])).toEqual([
			{ event: 'usage', data: 'line1\nline2' }
		]);
	});

	it('keeps a value that starts with a colon', () => {
		expect(framesOf(['data: a: b\n\n'])).toEqual([{ event: 'message', data: 'a: b' }]);
	});

	it('defaults the event name to "message"', () => {
		expect(framesOf(['data: x\n\n'])).toEqual([{ event: 'message', data: 'x' }]);
	});

	it('flushes a trailing frame with no blank line', () => {
		expect(framesOf(['event: done\ndata: {"ok":true}'])).toEqual([
			{ event: 'done', data: '{"ok":true}' }
		]);
	});
});

describe('readSse', () => {
	it('decodes a UTF-8 stream across chunk boundaries', async () => {
		const chunks = ['event: delta\ndata: {"text":"hé', 'llo"}\n\n', 'event: done\ndata: {}\n\n'];
		const seen: SseFrame[] = [];
		for await (const frame of readSse(streamOf(chunks))) seen.push(frame);
		expect(seen).toEqual([
			{ event: 'delta', data: '{"text":"héllo"}' },
			{ event: 'done', data: '{}' }
		]);
	});

	it('stops when the signal is already aborted', async () => {
		const controller = new AbortController();
		controller.abort();
		const seen: SseFrame[] = [];
		for await (const frame of readSse(streamOf(['data: x\n\n']), controller.signal)) {
			seen.push(frame);
		}
		expect(seen).toEqual([]);
	});
});
