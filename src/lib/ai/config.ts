/**
 * Studio AI build configuration.
 *
 * Everything is opt-in and overridable per deployment:
 *  - `PUBLIC_AI_SERVICE_URL` points at the Bitdigo Commercial Gateway
 *    (`https://api.bitdigo.com` in production, `http://localhost:4100` locally).
 *  - `PUBLIC_AI_ENABLED=false` removes the assistant entirely (kill switch).
 *  - `PUBLIC_AI_AUTH_DOMAIN` is the hostname placed in the `kind:22242`
 *    `domain` tag; must match gateway `NOSTR_AUTH_DOMAIN` (defaults to the
 *    service URL hostname without the port, e.g. `localhost`).
 */
import { env } from '$env/dynamic/public';

const configured = (env.PUBLIC_AI_SERVICE_URL ?? '').trim();

export const AI_SERVICE_URL = (configured || 'https://api.bitdigo.com').replace(/\/+$/, '');

/** Bitdigo Console URL for web-based billing/top-ups and API key management. */
export const AI_CONSOLE_URL =
	(env.PUBLIC_AI_CONSOLE_URL ?? '').trim().replace(/\/+$/, '') || 'https://console.bitdigo.com';

/** `false` hides every AI affordance — consent cannot override a build flag. */
export const AI_ENABLED = (env.PUBLIC_AI_ENABLED ?? 'true').trim() !== 'false';

/** App id registered in the gateway (`tenants.apps`); bound into the JWT at verify time. */
export const AI_APP_ID = (env.PUBLIC_AI_APP_ID ?? '').trim() || 'bitz';

/** Optional `X-Workspace-Id` for workspace-scoped gateway billing/sessions. */
export const AI_WORKSPACE_ID = (env.PUBLIC_AI_WORKSPACE_ID ?? '').trim();

/** Optional `X-App-Key`; required at sign-in when the gateway enforces app keys. */
export const AI_APP_KEY = (env.PUBLIC_AI_APP_KEY ?? '').trim();

/** Explicit NIP-42 `domain` tag value; empty = derive from `AI_SERVICE_URL` hostname. */
export const AI_AUTH_DOMAIN = (env.PUBLIC_AI_AUTH_DOMAIN ?? '').trim();

/** Dev/test only: scripted adapter, no auth, no credits, no network. */
export const AI_MOCK = (env.PUBLIC_AI_MOCK ?? '').trim() === '1';
