/**
 * Tiny Markdown parser for assistant replies.
 *
 * It returns a token tree instead of an HTML string, so the panel renders it
 * with ordinary Svelte elements. Model output can never become markup — there
 * is no HTML parse step and no `{@html}`.
 *
 * Supported: **bold**, *italic*, `code`, fenced code, #..### headings,
 * unordered/ordered lists, blank-line paragraphs, single-line breaks.
 */

export interface InlineToken {
	kind: 'text' | 'bold' | 'italic' | 'code';
	text: string;
}

export type MarkdownBlock =
	| { kind: 'paragraph'; lines: InlineToken[][] }
	| { kind: 'heading'; level: 1 | 2 | 3; tokens: InlineToken[] }
	| { kind: 'list'; ordered: boolean; items: InlineToken[][] }
	| { kind: 'code'; text: string };

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;

/** Split one line into text/bold/italic/code tokens. */
export function parseInline(line: string): InlineToken[] {
	const tokens: InlineToken[] = [];
	let last = 0;
	for (const match of line.matchAll(INLINE_RE)) {
		const index = match.index ?? 0;
		if (index > last) tokens.push({ kind: 'text', text: line.slice(last, index) });
		const raw = match[0];
		if (raw.startsWith('`')) {
			tokens.push({ kind: 'code', text: raw.slice(1, -1) });
		} else if (raw.startsWith('**')) {
			tokens.push({ kind: 'bold', text: raw.slice(2, -2) });
		} else {
			tokens.push({ kind: 'italic', text: raw.slice(1, -1) });
		}
		last = index + raw.length;
	}
	if (last < line.length) tokens.push({ kind: 'text', text: line.slice(last) });
	return tokens.length ? tokens : [{ kind: 'text', text: line }];
}

/** Parse the supported Markdown subset into blocks. */
export function parseMarkdown(source: string): MarkdownBlock[] {
	const lines = source.replace(/\r\n/g, '\n').split('\n');
	const blocks: MarkdownBlock[] = [];
	let paragraph: string[] = [];
	let list: { ordered: boolean; items: string[] } | null = null;
	let fence: string[] | null = null;

	const flushParagraph = () => {
		if (!paragraph.length) return;
		blocks.push({ kind: 'paragraph', lines: paragraph.map(parseInline) });
		paragraph = [];
	};
	const flushList = () => {
		if (!list) return;
		blocks.push({
			kind: 'list',
			ordered: list.ordered,
			items: list.items.map(parseInline)
		});
		list = null;
	};

	for (const line of lines) {
		if (line.trimStart().startsWith('```')) {
			if (fence) {
				blocks.push({ kind: 'code', text: fence.join('\n') });
				fence = null;
			} else {
				flushParagraph();
				flushList();
				fence = [];
			}
			continue;
		}
		if (fence) {
			fence.push(line);
			continue;
		}
		if (!line.trim()) {
			flushParagraph();
			flushList();
			continue;
		}

		const heading = /^(#{1,3})\s+(.*)$/.exec(line);
		if (heading) {
			flushParagraph();
			flushList();
			blocks.push({
				kind: 'heading',
				level: heading[1].length as 1 | 2 | 3,
				tokens: parseInline(heading[2])
			});
			continue;
		}

		const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
		if (bullet) {
			flushParagraph();
			if (!list || list.ordered) {
				flushList();
				list = { ordered: false, items: [] };
			}
			list.items.push(bullet[1]);
			continue;
		}

		const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
		if (numbered) {
			flushParagraph();
			if (!list || !list.ordered) {
				flushList();
				list = { ordered: true, items: [] };
			}
			list.items.push(numbered[1]);
			continue;
		}

		flushList();
		paragraph.push(line.trim());
	}

	if (fence) blocks.push({ kind: 'code', text: fence.join('\n') });
	flushParagraph();
	flushList();
	return blocks;
}
