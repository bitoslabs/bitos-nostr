import { describe, expect, it } from 'vitest';
import { findSecrets, redactForProvider, redactText } from './redact';

const NSEC = 'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqpqqqqqqq';
const OPENAI_KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz012345';

describe('redactForProvider', () => {
	it('redacts nostr secret keys', () => {
		const result = redactForProvider(`my key is ${NSEC} ok`);
		expect(result.text).not.toContain(NSEC);
		expect(result.text).toContain('nsec1[redacted]');
		expect(result.hits).toContain('nsec');
	});

	it('redacts provider API keys and bearer tokens', () => {
		const result = redactForProvider(
			`Authorization: Bearer abcdefghijklmnopqrstuvwx\n${OPENAI_KEY}`
		);
		expect(result.text).not.toContain('abcdefghijklmnopqrstuvwx');
		expect(result.text).not.toContain(OPENAI_KEY);
		expect(result.hits).toEqual(expect.arrayContaining(['bearer', 'api-key']));
	});

	it('redacts JSON secret fields', () => {
		expect(redactText('{"apiKey":"hunter2","name":"x"}')).toBe(
			'{"apiKey":"[redacted]","name":"x"}'
		);
	});

	it('strips credentials embedded in URLs', () => {
		expect(redactText('see https://user:pass@example.com/a')).toBe('see https://example.com/a');
	});

	it('leaves ordinary prompts untouched', () => {
		const prompt = 'Add three captions to this clip about a production bug';
		expect(redactForProvider(prompt)).toEqual({ text: prompt, hits: [] });
	});

	it('does not mangle a short hex id or a normal sentence with "sk-"', () => {
		const text = 'task-123 sk-4 short';
		expect(redactText(text)).toBe(text);
	});
});

describe('findSecrets', () => {
	it('finds secrets nested anywhere in a payload', () => {
		expect(
			findSecrets({ messages: [{ role: 'user', content: `token ${NSEC}` }], meta: { ok: true } })
		).toEqual(['nsec']);
	});

	it('returns nothing for a clean payload', () => {
		expect(findSecrets({ messages: [{ role: 'user', content: 'hello' }] })).toEqual([]);
	});
});
