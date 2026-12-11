/**
 * Payload redaction before anything leaves the device.
 *
 * The assistant should never be the reason a private key or token travels to
 * a model provider. This is a safety net on top of the consent gate: it runs
 * on user text and on any payload we assemble from editor state.
 */

const PATTERNS: { label: string; re: RegExp; replace: string }[] = [
	// Nostr secret keys (bech32 and ncryptsec).
	{ label: 'nsec', re: /\bnsec1[02-9ac-hj-np-z]{20,}\b/gi, replace: 'nsec1[redacted]' },
	{
		label: 'ncryptsec',
		re: /\bncryptsec1[02-9ac-hj-np-z]{20,}\b/gi,
		replace: 'ncryptsec1[redacted]'
	},
	// Provider API keys (OpenAI-style, Anthropic-style, Slack-style).
	{ label: 'api-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g, replace: 'sk-[redacted]' },
	{ label: 'api-key', re: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g, replace: 'sk-ant-[redacted]' },
	{ label: 'api-key', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, replace: 'xox[redacted]' },
	// Bearer tokens copied into a prompt.
	{ label: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, replace: 'Bearer [redacted]' },
	// JSON secret fields (`"apiKey": "…"`, `"secret": "…"`).
	{
		label: 'json-secret',
		re: /"(apiKey|apiSecret|secretKey|password|token)"\s*:\s*"[^"]*"/gi,
		replace: '"$1":"[redacted]"'
	}
];

export interface RedactionResult {
	text: string;
	/** Labels of the patterns that matched — useful for UI hints, never values. */
	hits: string[];
}

/** Redact secrets from free text; returns which classes were found. */
export function redactForProvider(input: string): RedactionResult {
	let text = input ?? '';
	const hits: string[] = [];
	for (const pattern of PATTERNS) {
		pattern.re.lastIndex = 0;
		if (!pattern.re.test(text)) continue;
		hits.push(pattern.label);
		pattern.re.lastIndex = 0;
		text = text.replace(pattern.re, pattern.replace);
	}
	// Credentials embedded in URLs (`https://user:pass@host/path`).
	const urlCreds = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi;
	if (urlCreds.test(text)) {
		hits.push('url-credentials');
		urlCreds.lastIndex = 0;
		text = text.replace(urlCreds, '$1');
	}
	return { text, hits };
}

/** Convenience wrapper when only the sanitized text matters. */
export function redactText(input: string): string {
	return redactForProvider(input).text;
}

const LEAK_PATTERNS: { label: string; re: RegExp }[] = [
	{ label: 'nsec', re: /\bnsec1[02-9ac-hj-np-z]{20,}\b/i },
	{ label: 'ncryptsec', re: /\bncryptsec1[02-9ac-hj-np-z]{20,}\b/i },
	{ label: 'api-key', re: /\bsk-(ant-)?[A-Za-z0-9_-]{16,}\b/ },
	{ label: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/i }
];

/**
 * Recursively find secret-looking strings in an outgoing payload.
 * Used by tests and as a last-line assertion before a request is sent.
 */
export function findSecrets(payload: unknown): string[] {
	const found = new Set<string>();
	const visit = (value: unknown, depth: number) => {
		if (depth > 12 || value === null || value === undefined) return;
		if (typeof value === 'string') {
			for (const pattern of LEAK_PATTERNS) {
				if (pattern.re.test(value)) found.add(pattern.label);
			}
			return;
		}
		if (Array.isArray(value)) {
			for (const item of value) visit(item, depth + 1);
			return;
		}
		if (typeof value === 'object') {
			for (const item of Object.values(value as Record<string, unknown>)) visit(item, depth + 1);
		}
	};
	visit(payload, 0);
	return [...found];
}
