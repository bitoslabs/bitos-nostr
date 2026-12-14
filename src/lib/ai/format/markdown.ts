/**
 * Tiny Markdown parser for assistant replies.
 *
 * It returns a token tree instead of an HTML string, so the panel renders it
 * with ordinary Svelte elements. Model output can never become markup — there
 * is no HTML parse step and no `{@html}`.
 *
 * Supported: **bold**, *italic*, `code`, fenced code, #..### headings,
 * unordered/ordered lists, pipe tables, blank-line paragraphs, single-line
 * breaks.
 */

export interface InlineToken {
	kind: 'text' | 'bold' | 'italic' | 'code';
	text: string;
}

export type TableAlign = 'left' | 'center' | 'right';

export type MarkdownBlock =
	| { kind: 'paragraph'; lines: InlineToken[][] }
	| { kind: 'heading'; level: 1 | 2 | 3; tokens: InlineToken[] }
	| { kind: 'list'; ordered: boolean; items: InlineToken[][] }
	| { kind: 'table'; align: TableAlign[]; header: InlineToken[][]; rows: InlineToken[][][] }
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

/** Split a pipe-table row into trimmed cells (`null` when it has no pipe). */
function splitRow(line: string): string[] | null {
	if (!line.includes('|')) return null;
	let body = line.trim();
	if (body.startsWith('|')) body = body.slice(1);
	if (body.endsWith('|')) body = body.slice(0, -1);
	return body.split('|').map((cell) => cell.trim());
}

/** `|---|:--:|` → per-column alignment; `null` when it is not a delimiter row. */
function parseAlignRow(line: string): TableAlign[] | null {
	const cells = splitRow(line);
	if (!cells?.length) return null;
	const align: TableAlign[] = [];
	for (const cell of cells) {
		const token = cell.replace(/\s+/g, '');
		if (!/^:?-{2,}:?$/.test(token)) return null;
		if (token.startsWith(':') && token.endsWith(':')) align.push('center');
		else if (token.endsWith(':')) align.push('right');
		else align.push('left');
	}
	return align;
}

/** Pad or trim a body row so every row spans the header's columns. */
function fitCells(cells: string[], width: number): string[] {
	if (cells.length === width) return cells;
	if (cells.length > width) return cells.slice(0, width);
	return [...cells, ...Array.from({ length: width - cells.length }, () => '')];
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

	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i]!;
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

		// Pipe table: a header row followed by a |---| delimiter row.
		const header = splitRow(line);
		const align = lines[i + 1] === undefined ? null : parseAlignRow(lines[i + 1]!);
		if (header && align && header.length === align.length) {
			flushParagraph();
			flushList();
			const rows: InlineToken[][][] = [];
			let j = i + 2;
			for (; j < lines.length; j += 1) {
				const raw = lines[j]!;
				const cells = splitRow(raw);
				// A blank line, a fence or another block start ends the table.
				if (!cells || !raw.trim()) break;
				rows.push(fitCells(cells, header.length).map(parseInline));
			}
			blocks.push({
				kind: 'table',
				align,
				header: header.map(parseInline),
				rows
			});
			i = j - 1;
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
