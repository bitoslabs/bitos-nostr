import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

describe('parseInline', () => {
	it('splits bold, italic and code', () => {
		expect(parseInline('**Strong** and *soft* and `code`')).toEqual([
			{ kind: 'bold', text: 'Strong' },
			{ kind: 'text', text: ' and ' },
			{ kind: 'italic', text: 'soft' },
			{ kind: 'text', text: ' and ' },
			{ kind: 'code', text: 'code' }
		]);
	});

	it('keeps plain text as one token', () => {
		expect(parseInline('just text')).toEqual([{ kind: 'text', text: 'just text' }]);
	});

	it('leaves unbalanced markers literal', () => {
		expect(parseInline('**not closed')).toEqual([{ kind: 'text', text: '**not closed' }]);
	});

	it('treats HTML as plain text', () => {
		expect(parseInline('<script>alert(1)</script>')).toEqual([
			{ kind: 'text', text: '<script>alert(1)</script>' }
		]);
	});
});

describe('parseMarkdown', () => {
	it('renders bullet lists', () => {
		expect(parseMarkdown('- one\n- two')).toEqual([
			{
				kind: 'list',
				ordered: false,
				items: [[{ kind: 'text', text: 'one' }], [{ kind: 'text', text: 'two' }]]
			}
		]);
	});

	it('renders ordered lists', () => {
		expect(parseMarkdown('1. first\n2. second')).toMatchObject([{ kind: 'list', ordered: true }]);
	});

	it('renders headings', () => {
		expect(parseMarkdown('## Captions')).toEqual([
			{ kind: 'heading', level: 2, tokens: [{ kind: 'text', text: 'Captions' }] }
		]);
	});

	it('keeps fenced code verbatim', () => {
		expect(parseMarkdown('```\n<b>not bold</b>\n```')).toEqual([
			{ kind: 'code', text: '<b>not bold</b>' }
		]);
	});

	it('renders a pipe table with alignment and inline tokens', () => {
		expect(parseMarkdown('| Step | Status |\n|:--|--:|\n| a | **b** |')).toEqual([
			{
				kind: 'table',
				align: ['left', 'right'],
				header: [[{ kind: 'text', text: 'Step' }], [{ kind: 'text', text: 'Status' }]],
				rows: [[[{ kind: 'text', text: 'a' }], [{ kind: 'bold', text: 'b' }]]]
			}
		]);
	});

	it('pads short table rows and stops the table at a blank line', () => {
		const blocks = parseMarkdown('A | B\n---|---\n1 |\n\n2');
		expect(blocks[0]).toMatchObject({
			kind: 'table',
			rows: [[[{ kind: 'text', text: '1' }], [{ kind: 'text', text: '' }]]]
		});
		expect(blocks[1]).toEqual({ kind: 'paragraph', lines: [[{ kind: 'text', text: '2' }]] });
	});

	it('keeps a pipe line as text when the next line is not a delimiter', () => {
		expect(parseMarkdown('a | b\nplain')).toEqual([
			{
				kind: 'paragraph',
				lines: [[{ kind: 'text', text: 'a | b' }], [{ kind: 'text', text: 'plain' }]]
			}
		]);
	});

	it('separates paragraphs and keeps single newlines', () => {
		expect(parseMarkdown('first\n\nsecond')).toEqual([
			{ kind: 'paragraph', lines: [[{ kind: 'text', text: 'first' }]] },
			{ kind: 'paragraph', lines: [[{ kind: 'text', text: 'second' }]] }
		]);
		expect(parseMarkdown('one\ntwo')).toMatchObject([
			{
				kind: 'paragraph',
				lines: [[{ kind: 'text', text: 'one' }], [{ kind: 'text', text: 'two' }]]
			}
		]);
	});

	it('returns nothing for whitespace', () => {
		expect(parseMarkdown('   \n ')).toEqual([]);
	});
});
