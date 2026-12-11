/**
 * Device-local registry of remote MCP servers and their discovered tools.
 *
 * Servers are user-configured external destinations: connecting calls
 * `initialize` + `tools/list` (no project data), and tool calls happen only
 * after the session's approval policy allows them. Nothing is persisted
 * except the server list; tools are rediscovered per session.
 */
import { browser } from '$app/environment';
import { McpClient, type McpToolInfo } from './client';
import type { AiToolDefinition } from '../transport/types';

const STORAGE_KEY = 'bitos:ai:mcp';
const MAX_TOOLS_PER_SERVER = 24;
const MAX_SCHEMA_BYTES = 7000;

export interface McpServerConfig {
	id: string;
	name: string;
	url: string;
	/** Device-local bearer token; masked in the UI, never synced. */
	token: string;
}

export interface McpServerState {
	state: 'idle' | 'connecting' | 'ready' | 'error';
	toolCount: number;
	error?: string;
}

export interface McpToolRef {
	serverId: string;
	serverName: string;
	/** Original tool name on the server. */
	name: string;
	/** Namespaced name the model sees (`mcp_<server>_<tool>`). */
	namespaced: string;
	description: string;
	inputSchema: Record<string, unknown>;
	readOnly: boolean;
	destructive: boolean;
}

interface StoredServer {
	id: string;
	name: string;
	url: string;
	token?: string;
}

function slug(value: string, max = 24): string {
	const cleaned = value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, max);
	return cleaned || 'server';
}

function safeUrl(raw: string): string | null {
	try {
		const url = new URL(raw.trim());
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
	} catch {
		return null;
	}
}

class McpRegistry {
	servers = $state<McpServerConfig[]>([]);
	states = $state<Record<string, McpServerState>>({});
	tools = $state<McpToolRef[]>([]);

	private clients = new Map<string, McpClient>();

	constructor() {
		if (!browser) return;
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			const parsed = raw ? (JSON.parse(raw) as StoredServer[]) : [];
			if (Array.isArray(parsed)) {
				this.servers = parsed
					.filter((item) => item?.id && item?.name && safeUrl(item?.url ?? ''))
					.map((item) => ({
						id: String(item.id),
						name: String(item.name).slice(0, 40),
						url: String(item.url),
						token: typeof item.token === 'string' ? item.token : ''
					}));
			}
		} catch {
			this.servers = [];
		}
	}

	get hasServers(): boolean {
		return this.servers.length > 0;
	}

	addServer(input: {
		name: string;
		url: string;
		token?: string;
	}): McpServerConfig | { error: string } {
		const url = safeUrl(input.url);
		if (!url) return { error: 'Enter an http(s) MCP endpoint URL.' };
		const name = input.name.trim() || new URL(url).host;
		if (this.servers.some((server) => server.name.toLowerCase() === name.toLowerCase())) {
			return { error: 'A server with that name already exists.' };
		}
		if (this.servers.length >= 4) {
			return { error: 'Four MCP servers is the limit.' };
		}
		const server: McpServerConfig = {
			id: crypto.randomUUID(),
			name: name.slice(0, 40),
			url,
			token: input.token?.trim() ?? ''
		};
		this.servers = [...this.servers, server];
		this.persist();
		return server;
	}

	removeServer(id: string): void {
		this.servers = this.servers.filter((server) => server.id !== id);
		this.tools = this.tools.filter((tool) => tool.serverId !== id);
		this.clients.delete(id);
		const nextStates = { ...this.states };
		delete nextStates[id];
		this.states = nextStates;
		this.persist();
	}

	async connect(id: string): Promise<McpServerState> {
		const server = this.servers.find((item) => item.id === id);
		if (!server) {
			const missing: McpServerState = { state: 'error', toolCount: 0, error: 'Unknown server' };
			return missing;
		}
		this.states = { ...this.states, [id]: { state: 'connecting', toolCount: 0 } };
		this.tools = this.tools.filter((tool) => tool.serverId !== id);
		try {
			const client = new McpClient({ url: server.url, token: server.token });
			await client.initialize();
			const discovered = (await client.listTools()).slice(0, MAX_TOOLS_PER_SERVER);
			this.clients.set(id, client);

			// Plain array: this is a transient local lookup, not reactive state.
			const used = this.tools.map((tool) => tool.namespaced);
			const rows: McpToolRef[] = [];
			for (const tool of discovered) {
				const namespaced = this.namespacedFor(server, tool, used);
				if (!namespaced) continue;
				used.push(namespaced);
				rows.push({
					serverId: id,
					serverName: server.name,
					name: tool.name,
					namespaced,
					description: tool.description,
					inputSchema: tool.inputSchema,
					readOnly: tool.readOnly,
					destructive: tool.destructive
				});
			}
			this.tools = [...this.tools, ...rows];
			const state: McpServerState = { state: 'ready', toolCount: rows.length };
			this.states = { ...this.states, [id]: state };
			return state;
		} catch (error) {
			const message =
				error instanceof Error
					? error.name === 'AbortError'
						? 'Timed out'
						: error.message
					: 'Connection failed';
			const state: McpServerState = {
				state: 'error',
				toolCount: 0,
				error: `${message}. The server must allow browser (CORS) requests.`
			};
			this.states = { ...this.states, [id]: state };
			return state;
		}
	}

	/** Connect anything not ready yet (called lazily before a turn). */
	async ensureReady(): Promise<void> {
		for (const server of this.servers) {
			const state = this.states[server.id];
			if (state?.state === 'ready') continue;
			await this.connect(server.id);
		}
	}

	/** Model-facing tool definitions, bounded to the service's schema caps. */
	toolDefinitions(): AiToolDefinition[] {
		return this.tools
			.filter((tool) => byteLength(tool.inputSchema) <= MAX_SCHEMA_BYTES)
			.map((tool) => ({
				name: tool.namespaced,
				description: `[${tool.serverName}] ${tool.description || tool.name}`.slice(0, 512),
				parameters: tool.inputSchema
			}));
	}

	toolByNamespaced(name: string): McpToolRef | undefined {
		return this.tools.find((tool) => tool.namespaced === name);
	}

	async callTool(
		name: string,
		args: Record<string, unknown>
	): Promise<{ text: string; isError: boolean }> {
		const tool = this.toolByNamespaced(name);
		if (!tool) throw new Error('Unknown MCP tool');
		let client = this.clients.get(tool.serverId);
		if (!client) {
			await this.connect(tool.serverId);
			client = this.clients.get(tool.serverId);
		}
		if (!client) throw new Error('MCP server is not connected');
		return client.callTool(tool.name, args);
	}

	private namespacedFor(
		server: McpServerConfig,
		tool: McpToolInfo,
		used: string[]
	): string | null {
		const serverSlug = slug(server.name);
		const toolSlug = tool.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '')
			.slice(0, 32);
		if (!toolSlug) return null;
		const name = `mcp_${serverSlug}_${toolSlug}`.slice(0, 64);
		if (!used.includes(name)) return name;
		// Collision after sanitising — add a short suffix.
		for (let n = 2; n < 10; n += 1) {
			const candidate = `${name.slice(0, 61)}_${n}`;
			if (!used.includes(candidate)) return candidate;
		}
		return null;
	}

	private persist(): void {
		if (!browser) return;
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.servers));
		} catch {
			/* storage blocked — servers stay in memory */
		}
	}
}

function byteLength(value: unknown): number {
	try {
		return new TextEncoder().encode(JSON.stringify(value)).length;
	} catch {
		return Number.POSITIVE_INFINITY;
	}
}

export const mcpRegistry = new McpRegistry();
