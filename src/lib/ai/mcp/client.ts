/**
 * Minimal MCP client over Streamable HTTP (JSON-RPC 2.0).
 *
 * Browsers cannot spawn stdio servers, so this only speaks to remote HTTP MCP
 * endpoints. Responses may be plain JSON or an SSE stream; both are handled.
 * Every call is bounded by a timeout, and nothing here executes a tool — the
 * session decides whether an approval card is required first.
 */

export interface McpToolInfo {
	name: string;
	description: string;
	inputSchema: Record<string, unknown>;
	readOnly: boolean;
	destructive: boolean;
}

export interface McpCallResult {
	text: string;
	isError: boolean;
}

export interface McpClientOptions {
	url: string;
	/** Optional bearer token for the server. */
	token?: string | null;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
	/** Injected for tests. */
	protocolVersion?: string;
}

interface JsonRpcMessage {
	jsonrpc: '2.0';
	id?: number | string | null;
	method?: string;
	params?: unknown;
	result?: unknown;
	error?: { code?: number; message?: string };
}

const DEFAULT_TIMEOUT_MS = 20_000;

export class McpClient {
	readonly url: string;
	private readonly token: string | null;
	private readonly fetchImpl: typeof fetch;
	private readonly timeoutMs: number;
	private readonly protocolVersion: string;
	private sessionId: string | null = null;
	private nextId = 1;

	constructor(options: McpClientOptions) {
		this.url = options.url;
		this.token = options.token?.trim() || null;
		this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
		this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		this.protocolVersion = options.protocolVersion ?? '2025-06-18';
	}

	/** initialize + notifications/initialized. Safe to call repeatedly. */
	async initialize(): Promise<{ serverName: string; protocolVersion: string }> {
		const result = (await this.request('initialize', {
			protocolVersion: this.protocolVersion,
			capabilities: {},
			clientInfo: { name: 'bitos-meme-studio', version: '1.0.0' }
		})) as { serverInfo?: { name?: string }; protocolVersion?: string };
		await this.notify('notifications/initialized');
		return {
			serverName: result?.serverInfo?.name ?? 'MCP server',
			protocolVersion: result?.protocolVersion ?? this.protocolVersion
		};
	}

	async listTools(): Promise<McpToolInfo[]> {
		const rows: McpToolInfo[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < 10; page += 1) {
			const result = (await this.request('tools/list', cursor ? { cursor } : {})) as {
				tools?: Array<{
					name?: string;
					description?: string;
					inputSchema?: Record<string, unknown>;
					annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
				}>;
				nextCursor?: string;
			};
			for (const tool of result?.tools ?? []) {
				if (!tool?.name) continue;
				rows.push({
					name: tool.name,
					description: (tool.description ?? '').slice(0, 512),
					inputSchema:
						tool.inputSchema && typeof tool.inputSchema === 'object'
							? tool.inputSchema
							: { type: 'object', properties: {} },
					readOnly: tool.annotations?.readOnlyHint === true,
					destructive: tool.annotations?.destructiveHint === true
				});
			}
			if (!result?.nextCursor) break;
			cursor = result.nextCursor;
		}
		return rows;
	}

	async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
		const result = (await this.request('tools/call', { name, arguments: args })) as {
			content?: Array<{ type?: string; text?: string }>;
			isError?: boolean;
		};
		const text = (result?.content ?? [])
			.filter((part) => part?.type === 'text' && typeof part.text === 'string')
			.map((part) => part.text)
			.join('\n');
		return { text: text.slice(0, 100_000), isError: result?.isError === true };
	}

	/** One JSON-RPC request with timeout, session header, and SSE support. */
	private async request(method: string, params: unknown): Promise<unknown> {
		const id = this.nextId++;
		const message = await this.post({ jsonrpc: '2.0', id, method, params }, true);
		if (!message) throw new Error(`MCP ${method}: empty response`);
		if (message.error) {
			throw new Error(message.error.message || `MCP ${method} failed`);
		}
		return message.result;
	}

	private async notify(method: string): Promise<void> {
		await this.post({ jsonrpc: '2.0', method }, false);
	}

	private async post(
		body: JsonRpcMessage,
		expectResponse: boolean
	): Promise<JsonRpcMessage | null> {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.timeoutMs);
		try {
			const response = await this.fetchImpl(this.url, {
				method: 'POST',
				headers: this.headers(),
				body: JSON.stringify(body),
				signal: controller.signal
			});
			this.captureSession(response);
			if (!response.ok) {
				throw new Error(`MCP HTTP ${response.status}`);
			}
			if (!expectResponse) return null;
			const type = response.headers.get('content-type') ?? '';
			if (type.includes('text/event-stream')) {
				return await readJsonRpcFromSse(response, body.id);
			}
			return (await response.json()) as JsonRpcMessage;
		} finally {
			clearTimeout(timer);
		}
	}

	private headers(): Record<string, string> {
		return {
			'Content-Type': 'application/json',
			Accept: 'application/json, text/event-stream',
			...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
			...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
			...(this.sessionId ? { 'MCP-Protocol-Version': this.protocolVersion } : {})
		};
	}

	private captureSession(response: Response): void {
		const session = response.headers.get('mcp-session-id');
		if (session) this.sessionId = session;
	}
}

/** Pull the JSON-RPC response matching `id` out of an SSE body. */
async function readJsonRpcFromSse(
	response: Response,
	id: number | string | null | undefined
): Promise<JsonRpcMessage | null> {
	const reader = response.body?.getReader();
	if (!reader) return null;
	const decoder = new TextDecoder();
	let buffer = '';
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
			let boundary = buffer.indexOf('\n\n');
			while (boundary !== -1) {
				const frame = buffer.slice(0, boundary);
				buffer = buffer.slice(boundary + 2);
				const data = frame
					.split('\n')
					.filter((line) => line.startsWith('data:'))
					.map((line) => line.slice(5).trimStart())
					.join('\n');
				if (data) {
					try {
						const parsed = JSON.parse(data) as JsonRpcMessage;
						if (parsed.id === id) return parsed;
					} catch {
						/* malformed frame — keep reading */
					}
				}
				boundary = buffer.indexOf('\n\n');
			}
		}
		return null;
	} finally {
		reader.releaseLock();
	}
}
