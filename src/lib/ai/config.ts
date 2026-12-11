/**
 * Studio AI build configuration.
 *
 * Everything is opt-in and overridable per deployment:
 *  - `PUBLIC_AI_SERVICE_URL` points at the built-in service (default prod).
 *  - `PUBLIC_AI_ENABLED=false` removes the assistant entirely (kill switch).
 */
import { env } from '$env/dynamic/public';

const configured = (env.PUBLIC_AI_SERVICE_URL ?? '').trim();

export const AI_SERVICE_URL = (configured || 'https://ai.bitdigo.com').replace(/\/+$/, '');

/** `false` hides every AI affordance — consent cannot override a build flag. */
export const AI_ENABLED = (env.PUBLIC_AI_ENABLED ?? 'true').trim() !== 'false';

/** App id registered in the service; bound into the JWT at verify time. */
export const AI_APP_ID = 'bitos';

/** Optional `X-App-Key`; required at sign-in when the service enforces app keys. */
export const AI_APP_KEY = (env.PUBLIC_AI_APP_KEY ?? '').trim();

/** Dev/test only: scripted adapter, no auth, no credits, no network. */
export const AI_MOCK = (env.PUBLIC_AI_MOCK ?? '').trim() === '1';
