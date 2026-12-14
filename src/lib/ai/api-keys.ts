/**
 * Personal API keys (`bdgo_sk_...`) for external CLI tools.
 *
 * Key management always talks to the built-in service with the user's JWT,
 * regardless of which provider backs the chat panel. The service returns the
 * plaintext key only once, at creation time.
 */
import { AI_SERVICE_URL } from './config';
import { aiAuth } from './transport/registry';
import { AiError } from './transport/types';

export interface ApiKeyRecord {
	id: string;
	name: string;
	appId: string;
	appName: string;
	prefix: string;
	createdAt: string;
	lastUsedAt: string | null;
	expiresAt: string | null;
}

export interface ApiKeyApp {
	id: string;
	name: string;
}

export interface ApiKeyList {
	keys: ApiKeyRecord[];
	availableApps: ApiKeyApp[];
}

export interface CreateApiKeyInput {
	name: string;
	appId?: string;
	expiresInDays?: number;
}

export interface CreatedApiKey {
	key: ApiKeyRecord;
	apiKey: string;
}

async function authorizedFetch(path: string, init: RequestInit = {}): Promise<Response> {
	const url = `${AI_SERVICE_URL}${path}`;
	const send = (token: string) =>
		fetch(url, {
			...init,
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				...(init.headers as Record<string, string> | undefined),
				Authorization: `Bearer ${token}`
			}
		});

	let token = await aiAuth.token();
	let response = await send(token);
	if (response.status === 401) {
		token = await aiAuth.token(true);
		response = await send(token);
	}
	return response;
}

async function readError(response: Response): Promise<AiError> {
	let code = response.status === 401 ? 'auth_error' : 'provider_error';
	let message = `Request failed (${response.status})`;
	try {
		const body = (await response.json()) as { error?: { code?: string; message?: string } };
		if (body.error?.code) code = body.error.code;
		if (body.error?.message) message = body.error.message;
	} catch {
		/* non-JSON error body — keep the status-derived defaults */
	}
	return new AiError(code, message, response.status);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const response = await authorizedFetch(path, init);
	if (!response.ok) throw await readError(response);
	return (await response.json()) as T;
}

export function getApiKeys(): Promise<ApiKeyList> {
	return request<ApiKeyList>('/v1/api-keys');
}

export function createApiKey(input: CreateApiKeyInput): Promise<CreatedApiKey> {
	return request<CreatedApiKey>('/v1/api-keys', {
		method: 'POST',
		body: JSON.stringify(input)
	});
}

export function revokeApiKey(id: string): Promise<{ ok: boolean }> {
	return request<{ ok: boolean }>(`/v1/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** OpenAI-compatible base URL for CLI configuration. */
export function openAiBaseUrl(): string {
	return AI_SERVICE_URL.endsWith('/v1') ? AI_SERVICE_URL : `${AI_SERVICE_URL}/v1`;
}
