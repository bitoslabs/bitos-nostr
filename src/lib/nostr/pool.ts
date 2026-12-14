/**
 * Relay pool — a thin singleton over nostr-tools' SimplePool. The typed
 * `subscribeMany` accepts a single Filter, so when callers pass several OR'd
 * filters we open one subscription per filter and return a combined closer.
 * The pool is only meaningful in the browser; importing this module on the
 * server is safe (the singleton is lazily constructed).
 */
import { browser } from '$app/environment';
import { SimplePool } from 'nostr-tools/pool';
import type { Filter } from 'nostr-tools/filter';
import type { Event } from 'nostr-tools/pure';
import { relays } from './relays.svelte';

let pool: SimplePool | null = null;
const RELAY_KIND_SUPPORT_CACHE_KEY = 'bitos:relay-kind-support:v1';

/** Observer for relay `OK: true` acknowledgements (plan §12.2 — the outbox
 *  durability tracking needs per-relay outcomes). pool stays a thin relay
 *  layer; the outbox store subscribes from app wiring. */
type AckObserver = (eventId: string, relayUrl: string) => void;
const ackObservers = new Set<AckObserver>();

export function onRelayAck(observer: AckObserver): () => void {
	ackObservers.add(observer);
	return () => ackObservers.delete(observer);
}

function notifyAck(eventId: string, relayUrl: string) {
	for (const observer of ackObservers) {
		try {
			observer(eventId, relayUrl);
		} catch {
			/* observers must never break publishing */
		}
	}
}

type RelayKindSupportCache = Record<
	string,
	{
		unsupportedKinds?: Record<string, { reason: string; at: number }>;
	}
>;

function getPool(): SimplePool {
	if (!browser) throw new Error('Pool is only available in the browser');
	if (!pool) pool = new SimplePool();
	return pool;
}

function loadRelayKindSupportCache(): RelayKindSupportCache {
	if (!browser) return {};
	try {
		const raw = localStorage.getItem(RELAY_KIND_SUPPORT_CACHE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as RelayKindSupportCache;
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

function saveRelayKindSupportCache(cache: RelayKindSupportCache) {
	if (!browser) return;
	localStorage.setItem(RELAY_KIND_SUPPORT_CACHE_KEY, JSON.stringify(cache));
}

function relayRejectsKind(reason: string, kind: number): boolean {
	const text = reason.toLowerCase();
	const mentionsUnsupported = /(unsupported|not supported|does not support|unsupported kind)/i.test(
		text
	);
	const mentionsKindPolicy =
		/(kind|event type|event kind)/i.test(text) &&
		/(blocked|rejected|invalid|denied|forbidden|policy|not allowed|disabled)/i.test(text);
	const mentionsSpecificKind = text.includes(`${kind}`);
	return mentionsUnsupported || (mentionsKindPolicy && mentionsSpecificKind);
}

function isRelayKindUnsupported(url: string, kind: number): boolean {
	const cache = loadRelayKindSupportCache();
	return !!cache[url]?.unsupportedKinds?.[`${kind}`];
}

function markRelayKindUnsupported(url: string, kind: number, reason: string) {
	const cache = loadRelayKindSupportCache();
	cache[url] = cache[url] ?? {};
	cache[url].unsupportedKinds = cache[url].unsupportedKinds ?? {};
	cache[url].unsupportedKinds![`${kind}`] = { reason, at: Math.floor(Date.now() / 1000) };
	saveRelayKindSupportCache(cache);
}

export interface SubscriptionHandlers {
	onevent?: (ev: Event) => void;
	oneose?: () => void;
	onclose?: (reasons: { url: string; reason: string }[]) => void;
}

export interface ProgressiveQueryHandlers {
	onPrimary?: (events: Event[]) => void;
	onSecondary?: (events: Event[]) => void;
}

function dedupeEvents(events: Event[]): Event[] {
	const seen = new Set<string>();
	return events.filter((event) => {
		if (seen.has(event.id)) return false;
		seen.add(event.id);
		return true;
	});
}

async function runQuery(
	urls: string[],
	filters: Filter[],
	params?: { maxWait?: number }
): Promise<Event[]> {
	if (!urls.length || !filters.length) return [];
	const p = getPool();
	const settled = await Promise.allSettled(
		filters.map((filter) => p.querySync(urls, filter, params))
	);
	const batches = settled
		.filter((result): result is PromiseFulfilledResult<Event[]> => result.status === 'fulfilled')
		.map((result) => result.value);
	return dedupeEvents(batches.flat());
}

async function publishToUrls(
	urls: string[],
	event: Event
): Promise<{
	accepted: string[];
	failures: string[];
}> {
	if (!urls.length) return { accepted: [], failures: [] };
	const results = await Promise.allSettled(getPool().publish(urls, event));
	const accepted: string[] = [];
	const failures: string[] = [];

	for (const [index, result] of results.entries()) {
		const url = urls[index];
		if (result.status === 'fulfilled') {
			accepted.push(result.value);
			notifyAck(event.id, result.value);
			continue;
		}

		const reason =
			result.reason instanceof Error
				? result.reason.message
				: typeof result.reason === 'string'
					? result.reason
					: JSON.stringify(result.reason);
		failures.push(`${url}: ${reason}`);
		if (relayRejectsKind(reason, event.kind)) {
			markRelayKindUnsupported(url, event.kind, reason);
		}
	}

	return { accepted, failures };
}

/** Subscribe to one or more filters across all *read* relays. */
export function subscribe(filters: Filter[], handlers: SubscriptionHandlers): () => void {
	if (!browser) return () => {};
	const urls = relays.urls;
	if (!urls.length || !filters.length) return () => {};
	const p = getPool();

	const closers: Array<() => void> = [];
	for (const filter of filters) {
		const sub = p.subscribeMany(urls, filter, {
			onevent: handlers.onevent,
			oneose: handlers.oneose,
			onclose: handlers.onclose
		});
		closers.push(() => {
			try {
				sub.close();
			} catch {
				/* ignore */
			}
		});
	}
	return () => closers.forEach((c) => c());
}

/** Fetch stored events once (REQ then auto-close after EOSE). */
export function queryOnce(filters: Filter[]): Promise<Event[]> {
	if (!browser) return Promise.resolve([]);
	const urls = relays.urls;
	if (!urls.length) return Promise.resolve([]);
	return runQuery(urls, filters);
}

/** Query explicit read-only relay URLs without changing the user's relay
 * settings. Used by the optional discovery layer for public feed candidates. */
export function queryUrls(
	urls: string[],
	filters: Filter[],
	params?: { maxWait?: number }
): Promise<Event[]> {
	if (!browser) return Promise.resolve([]);
	return runQuery([...new Set(urls)], filters, params);
}

/** Subscribe to filters on explicit relay URLs (e.g. NIP-29 group relays)
 * without touching the user's configured relay list. */
export function subscribeUrls(
	urls: string[],
	filters: Filter[],
	handlers: SubscriptionHandlers
): () => void {
	if (!browser || !urls.length || !filters.length) return () => {};
	const p = getPool();
	const closers: Array<() => void> = [];
	for (const filter of filters) {
		const sub = p.subscribeMany([...new Set(urls)], filter, {
			onevent: handlers.onevent,
			oneose: handlers.oneose,
			onclose: handlers.onclose
		});
		closers.push(() => {
			try {
				sub.close();
			} catch {
				/* ignore */
			}
		});
	}
	return () => closers.forEach((c) => c());
}

/** Publish to explicit relay URLs (e.g. a NIP-29 group relay). Throws when
 * every target relay rejects, mirroring `publish()`'s behavior. */
export async function publishUrls(urls: string[], event: Event): Promise<string[]> {
	if (!browser) throw new Error('publishUrls() is only available in the browser');
	if (!urls.length) throw new Error('No target relays given');
	const { accepted, failures } = await publishToUrls([...new Set(urls)], event);
	if (!accepted.length) {
		throw new Error(`Failed to publish kind ${event.kind}: ${failures.join(' | ')}`);
	}
	return accepted;
}

/** Query the primary read relay first, then merge secondary relays in the background. */
export async function queryPrimaryFirst(
	filters: Filter[],
	handlers: ProgressiveQueryHandlers = {}
): Promise<Event[]> {
	if (!browser) return [];
	const allUrls = relays.orderedReadUrls;
	if (!allUrls.length) return [];
	const primaryUrls = relays.primaryUrls.length ? relays.primaryUrls : allUrls.slice(0, 1);
	const secondaryUrls = allUrls.filter((url) => !primaryUrls.includes(url));

	const primaryEvents = await runQuery(primaryUrls, filters);
	handlers.onPrimary?.(primaryEvents);

	if (secondaryUrls.length) {
		void runQuery(secondaryUrls, filters)
			.then((secondaryEvents) => {
				if (!secondaryEvents.length) return;
				handlers.onSecondary?.(dedupeEvents([...primaryEvents, ...secondaryEvents]));
			})
			.catch(() => {
				/* background merge is best-effort */
			});
	}

	return primaryEvents;
}

/** Query primary and secondary relays concurrently, exposing a progressive
 * primary result followed by a deduplicated merge. Useful for interactive
 * search where waiting for one slow relay should not block the UI. */
export async function queryParallelProgressive(
	filters: Filter[],
	handlers: ProgressiveQueryHandlers = {}
): Promise<Event[]> {
	if (!browser) return [];
	const allUrls = relays.orderedReadUrls;
	if (!allUrls.length) return [];
	const primaryUrls = relays.primaryUrls.length ? relays.primaryUrls : allUrls.slice(0, 1);
	const secondaryUrls = allUrls.filter((url) => !primaryUrls.includes(url));

	const primaryPromise = runQuery(primaryUrls, filters);
	const secondaryPromise = runQuery(secondaryUrls, filters);
	const primaryEvents = await primaryPromise;
	handlers.onPrimary?.(primaryEvents);

	if (secondaryUrls.length) {
		void secondaryPromise
			.then((secondaryEvents) => {
				if (!secondaryEvents.length) return;
				handlers.onSecondary?.(dedupeEvents([...primaryEvents, ...secondaryEvents]));
			})
			.catch(() => {
				/* background merge is best-effort */
			});
	}

	return primaryEvents;
}

/**
 * Smart single-event lookup by id — the cheapest read path for interactive
 * chain walking (remix lineage, publish-time cycle guards). Order:
 *
 *   1. `hintUrls` first (e.g. the relays stamped in a `remix` tag by the
 *      publisher — where the source is known to live), bounded by
 *      `PRIMARY_MAX_WAIT_MS`;
 *   2. the user's primary read relay with the same short budget;
 *   3. every other read relay queried in parallel (unbounded wait — this is
 *      the fallback of last resort, so let stragglers land).
 *
 * A miss everywhere returns null rather than throwing: a missing event is a
 * chain's natural end (pruned history), not an error callers can act on.
 */
export const SMART_LOOKUP_PRIMARY_MAX_WAIT_MS = 2_000;
const RELAY_URL_RE = /^wss?:\/\//i;

export async function lookupEventById(
	eventId: string,
	hintUrls: string[] = []
): Promise<Event | null> {
	if (!browser) return null;
	if (!relays.orderedReadUrls.length) return null;

	const tried = new Set<string>();
	const filter = [{ ids: [eventId], limit: 1 }];

	// 1. Publisher-stamped relay hints (deduped, ws/wss only, unknown to the
	//    user's list are queried via the explicit-URL path without touching
	//    the user's relay settings).
	const hints = hintUrls.filter(
		(url) => RELAY_URL_RE.test(url) && !tried.has(url) && tried.add(url)
	);
	if (hints.length) {
		const found = await queryUrls(hints, filter, {
			maxWait: SMART_LOOKUP_PRIMARY_MAX_WAIT_MS
		}).catch(() => []);
		if (found[0]) return found[0];
	}

	// 2. The user's primary read relay, short budget.
	const primaryUrls = relays.primaryUrls.length
		? relays.primaryUrls
		: relays.orderedReadUrls.slice(0, 1);
	primaryUrls.forEach((url) => tried.add(url));
	if (primaryUrls.length) {
		const found = await queryUrls(primaryUrls, filter, {
			maxWait: SMART_LOOKUP_PRIMARY_MAX_WAIT_MS
		}).catch(() => []);
		if (found[0]) return found[0];
	}

	// 3. Everything else, in parallel, no budget.
	const rest = relays.orderedReadUrls.filter((url) => !tried.has(url));
	if (!rest.length) return null;
	const found = await queryUrls(rest, filter).catch(() => []);
	return found[0] ?? null;
}

/** Smart tag lookup: `lookupEventById` with the event body stripped, for
 *  loaders that only need ancestry (`remixChainOf` / `wouldCycle`). */
export async function lookupEventTags(
	eventId: string,
	hintUrls: string[] = []
): Promise<string[][] | null> {
	const event = await lookupEventById(eventId, hintUrls);
	return event ? event.tags : null;
}

/** Publish a signed event to all *write* relays. */
export async function publish(event: Event): Promise<string[]> {
	if (!browser) throw new Error('publish() is only available in the browser');
	const urls = relays.orderedWriteUrls;
	if (!urls.length) throw new Error('No write-enabled relays configured');

	const candidateUrls = urls.filter((url) => !isRelayKindUnsupported(url, event.kind));
	if (!candidateUrls.length) {
		throw new Error(`All write relays previously rejected kind ${event.kind}; skipping publish`);
	}
	const primaryUrls = relays.primaryWriteUrls.length
		? candidateUrls.filter((url) => relays.primaryWriteUrls.includes(url))
		: candidateUrls.slice(0, 1);
	const secondaryUrls = candidateUrls.filter((url) => !primaryUrls.includes(url));

	const primaryResult = await publishToUrls(primaryUrls, event);
	if (primaryResult.accepted.length) {
		if (secondaryUrls.length) {
			void publishToUrls(secondaryUrls, event).catch(() => {
				/* background write fan-out is best-effort */
			});
		}
		return primaryResult.accepted;
	}

	const secondaryResult = await publishToUrls(secondaryUrls, event);
	const accepted = [...primaryResult.accepted, ...secondaryResult.accepted];
	const failures = [...primaryResult.failures, ...secondaryResult.failures];
	if (!accepted.length) {
		throw new Error(
			`Failed to publish kind ${event.kind} to write relays: ${failures.join(' | ')}`
		);
	}
	return accepted;
}

/** Open the WS to every relay so the pool pre-connects (warm-up). */
export function ensureConnected() {
	if (!browser) return;
	for (const url of relays.urls) {
		try {
			// ensureRelay returns a promise; an unreachable relay rejects with
			// "connection failed". Left unhandled it becomes an unhandled
			// rejection (console noise, error-report noise) for a condition the
			// UI already surfaces as failed subscriptions.
			void getPool()
				.ensureRelay(url)
				.catch(() => undefined);
		} catch {
			/* connection issues surface as failed subscriptions */
		}
	}
}
