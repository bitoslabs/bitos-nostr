import { describe, expect, it } from 'vitest';
import { McpClient } from './client';

function sseResponse(messages: unknown[]): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const message of messages) {
				controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(message)}\n\n`));
			}
			controller.close();
		}
	});
	return new Response(body, {
		status: 200,
		headers: { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 'sess-1' }
	});
}

function jsonResponse(payload: unknown, init: ResponseInit = {}): Response {
	return new Response(JSON.stringify(payload), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
		...init
	});
}

describe('McpClient', () => {
	it('initializes, captures the session header, and sends it on later calls', async () => {
		const calls: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
		let step = 0;
		const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
			calls.push({ headers: (init?.headers ?? {}) as Record<string, string>, body });
			step += 1;
			if (step === 1) {
				return jsonResponse(
					{
						jsonrpc: '2.0',
						id: body.id,
						result: { protocolVersion: '2025-06-18', serverInfo: { name: 'Lab' } }
					},
					{ headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' } }
				);
			}
			if (step === 2) {
				return new Response(null, { status: 202 });
			}
			return jsonResponse({ jsonrpc: '2.0', id: body.id, result: { tools: [] } });
		}) as typeof fetch;

		const client = new McpClient({ url: 'https://mcp.test/mcp', token: 'tok', fetchImpl });
		const info = await client.initialize();
		expect(info.serverName).toBe('Lab');
		expect(info.protocolVersion).toBe('2025-06-18');

		await client.listTools();
		expect(calls[0].headers.Authorization).toBe('Bearer tok');
		expect(calls[0].headers['Mcp-Session-Id']).toBeUndefined();
		expect(calls[2].headers['Mcp-Session-Id']).toBe('sess-1');
		expect(calls[2].headers['MCP-Protocol-Version']).toBe('2025-06-18');
	});

	it('maps tool annotations and paginates', async () => {
		let page = 0;
		const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
			page += 1;
			if (page === 1) {
				return jsonResponse({
					jsonrpc: '2.0',
					id: body.id,
					result: {
						tools: [
							{
								name: 'search',
								description: 'Search things',
								inputSchema: { type: 'object' },
								annotations: { readOnlyHint: true }
							}
						],
						nextCursor: 'p2'
					}
				});
			}
			return jsonResponse({
				jsonrpc: '2.0',
				id: body.id,
				result: {
					tools: [
						{
							name: 'delete_all',
							description: 'Danger',
							inputSchema: { type: 'object' },
							annotations: { destructiveHint: true }
						}
					]
				}
			});
		}) as typeof fetch;

		const client = new McpClient({ url: 'https://mcp.test/mcp', fetchImpl });
		const tools = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual(['search', 'delete_all']);
		expect(tools[0].readOnly).toBe(true);
		expect(tools[1].destructive).toBe(true);
	});

	it('reads a tools/call result from an SSE response', async () => {
		const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
			return sseResponse([
				{ jsonrpc: '2.0', method: 'notifications/progress', params: {} },
				{
					jsonrpc: '2.0',
					id: body.id,
					result: { content: [{ type: 'text', text: 'hello' }], isError: false }
				}
			]);
		}) as typeof fetch;

		const client = new McpClient({ url: 'https://mcp.test/mcp', fetchImpl });
		expect(await client.callTool('search', { q: 'x' })).toEqual({ text: 'hello', isError: false });
	});

	it('surfaces HTTP and JSON-RPC errors', async () => {
		const httpError = new McpClient({
			url: 'https://mcp.test/mcp',
			fetchImpl: (async () => new Response('nope', { status: 500 })) as typeof fetch
		});
		await expect(httpError.initialize()).rejects.toThrow('MCP HTTP 500');

		const rpcError = new McpClient({
			url: 'https://mcp.test/mcp',
			fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
				const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
				return jsonResponse({
					jsonrpc: '2.0',
					id: body.id,
					error: { code: -32601, message: 'Method not found' }
				});
			}) as typeof fetch
		});
		await expect(rpcError.listTools()).rejects.toThrow('Method not found');
	});
});
