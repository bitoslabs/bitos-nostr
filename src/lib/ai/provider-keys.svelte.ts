/**
 * Device-local provider keys for BYO models.
 *
 * Deliberately separate from `aiSettings` (which is synced in the NIP-78
 * settings backup): keys must never leave this device. "Don't remember"
 * keeps a key in sessionStorage so it dies with the tab.
 */
import { browser } from '$app/environment';
import type { AiProviderId } from './transport/types';

const STORAGE_KEY = 'bitos:ai:keys';

type KeyMap = Partial<Record<AiProviderId, string>>;

function readStorage(storage: Storage | null): KeyMap {
	if (!storage) return {};
	try {
		const raw = storage.getItem(STORAGE_KEY);
		return raw ? (JSON.parse(raw) as KeyMap) : {};
	} catch {
		return {};
	}
}

function writeStorage(storage: Storage | null, keys: KeyMap): void {
	if (!storage) return;
	try {
		storage.setItem(STORAGE_KEY, JSON.stringify(keys));
	} catch {
		/* storage blocked — the key stays in memory for this tab */
	}
}

class ProviderKeyStore {
	/** Persistent keys (localStorage). */
	private remembered = $state<KeyMap>({});
	/** Tab-only keys (sessionStorage). */
	private ephemeral = $state<KeyMap>({});

	constructor() {
		if (!browser) return;
		this.remembered = readStorage(window.localStorage);
		this.ephemeral = readStorage(window.sessionStorage);
	}

	get(id: AiProviderId): string | null {
		const key = this.remembered[id] ?? this.ephemeral[id] ?? '';
		return key.trim() ? key : null;
	}

	has(id: AiProviderId): boolean {
		return this.get(id) !== null;
	}

	/** Masked hint for the settings row — never the full key. */
	hint(id: AiProviderId): string | null {
		const key = this.get(id);
		if (!key) return null;
		if (key.length <= 8) return '••••';
		return `${key.slice(0, 3)}…${key.slice(-4)}`;
	}

	set(id: AiProviderId, key: string, remember = true): void {
		const value = key.trim();
		if (!value) {
			this.clear(id);
			return;
		}
		if (remember) {
			this.remembered = { ...this.remembered, [id]: value };
			this.ephemeral = { ...this.ephemeral, [id]: '' };
			writeStorage(browser ? window.localStorage : null, this.remembered);
			writeStorage(browser ? window.sessionStorage : null, this.ephemeral);
		} else {
			this.ephemeral = { ...this.ephemeral, [id]: value };
			this.remembered = { ...this.remembered, [id]: '' };
			writeStorage(browser ? window.sessionStorage : null, this.ephemeral);
			writeStorage(browser ? window.localStorage : null, this.remembered);
		}
	}

	clear(id: AiProviderId): void {
		const nextRemembered = { ...this.remembered };
		const nextEphemeral = { ...this.ephemeral };
		delete nextRemembered[id];
		delete nextEphemeral[id];
		this.remembered = nextRemembered;
		this.ephemeral = nextEphemeral;
		writeStorage(browser ? window.localStorage : null, nextRemembered);
		writeStorage(browser ? window.sessionStorage : null, nextEphemeral);
	}
}

export const providerKeys = new ProviderKeyStore();
