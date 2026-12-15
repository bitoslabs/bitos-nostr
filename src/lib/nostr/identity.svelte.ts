/**
 * Identity store — holds the logged-in Nostr keypair (hex sk/pk + npub/nsec),
 * persisted to localStorage. Keys are kept in memory only; nothing is sent
 * anywhere except to relays when signing/publishing. On first run there is no
 * identity and the UI shows onboarding.
 */
import { browser } from '$app/environment';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { nsecEncode, npubEncode, decode } from 'nostr-tools/nip19';
import type { Identity, LoginMethod, Profile } from './types';
import { bytesToHex, hexToBytes } from './hex';
import {
	connectWithBunker,
	connectWithNostrConnect,
	restoreNip46Signer,
	type Nip46Connection,
	type Nip46Signer
} from '$lib/auth/nip46';

const STORAGE_KEY = 'bitos:identity';
const ACCOUNTS_KEY = 'bitos:accounts';
const REMOTE_SESSION_KEY = 'bitos:remote-session';

interface StoredRemoteSession {
	method: 'extension' | 'nip46';
	pk: string;
	profile?: Profile;
	connection?: Nip46Connection;
}

export interface StoredAccount {
	sk: string;
	profile?: Profile;
	lastUsedAt: number;
}

export interface AccountSummary {
	pk: string;
	npub: string;
	profile?: Profile;
	lastUsedAt: number;
	active: boolean;
}

function buildIdentity(skHex: string, profile?: Profile): Identity {
	const pkHex = getPublicKey(hexToBytes(skHex));
	let nsec = '';
	let npub = '';
	try {
		nsec = nsecEncode(hexToBytes(skHex));
		npub = npubEncode(pkHex);
	} catch {
		/* nip19 needs crypto — ignore on SSR */
	}
	return { sk: skHex, pk: pkHex, npub, nsec, loginMethod: 'local', profile };
}

function buildRemoteIdentity(
	pkHex: string,
	method: Exclude<LoginMethod, 'local'>,
	profile?: Profile
): Identity {
	const pk = pkHex.toLowerCase();
	let npub = '';
	try {
		npub = npubEncode(pk);
	} catch {
		/* nip19 needs crypto — ignore on SSR */
	}
	return { sk: '', pk, npub, nsec: '', loginMethod: method, profile };
}

function hasNip07Provider(): boolean {
	return typeof window !== 'undefined' && !!window.nostr;
}

class IdentityStore {
	current = $state<Identity | null>(null);
	accounts = $state<AccountSummary[]>([]);
	ready = $state(false);
	/** Live NIP-46 signer when the active session uses a remote signer. */
	nip46Signer: Nip46Signer | null = null;
	private remoteSession: StoredRemoteSession | null = null;

	load = () => {
		if (!browser) return;
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (raw) {
				const parsed = JSON.parse(raw) as { sk: string; profile?: Profile };
				this.current = buildIdentity(parsed.sk, parsed.profile);
			} else {
				this.restoreRemoteSession();
			}
			this.loadAccounts();
			if (this.current?.sk) this.rememberAccount(this.current.sk, this.current.profile);
		} catch {
			/* ignore malformed storage */
		}
		this.ready = true;
	};

	private restoreRemoteSession() {
		let raw: string | null;
		try {
			raw = localStorage.getItem(REMOTE_SESSION_KEY);
		} catch {
			return;
		}
		if (!raw) return;
		try {
			const parsed = JSON.parse(raw) as StoredRemoteSession;
			if (parsed.method === 'extension') {
				if (!hasNip07Provider()) {
					localStorage.removeItem(REMOTE_SESSION_KEY);
					return;
				}
				this.remoteSession = parsed;
				this.current = buildRemoteIdentity(parsed.pk, 'extension', parsed.profile);
				return;
			}
			if (parsed.method === 'nip46' && parsed.connection) {
				this.nip46Signer = restoreNip46Signer(parsed.connection, {
					onAuth: (url) => this.openAuthUrl(url)
				});
				this.remoteSession = parsed;
				this.current = buildRemoteIdentity(parsed.connection.userPubkey, 'nip46', parsed.profile);
			}
		} catch {
			try {
				localStorage.removeItem(REMOTE_SESSION_KEY);
			} catch {
				/* ignore */
			}
		}
	}

	private openAuthUrl(url: string) {
		if (!browser) return;
		try {
			window.open(url, '_blank', 'noopener,noreferrer');
		} catch {
			/* popup blocked — signer apps can still show the approval themselves */
		}
	}

	private clearRemoteSession() {
		void this.nip46Signer?.close().catch(() => {});
		this.nip46Signer = null;
		this.remoteSession = null;
		if (browser) {
			try {
				localStorage.removeItem(REMOTE_SESSION_KEY);
			} catch {
				/* ignore */
			}
		}
	}

	private clearLocalStorageKey() {
		if (!browser) return;
		try {
			localStorage.removeItem(STORAGE_KEY);
		} catch {
			/* ignore */
		}
	}

	private persistRemoteSession(session: StoredRemoteSession) {
		this.remoteSession = session;
		if (!browser) return;
		try {
			localStorage.setItem(REMOTE_SESSION_KEY, JSON.stringify(session));
		} catch {
			/* storage unavailable — session stays in memory only */
		}
	}

	/** Sign in with a NIP-07 browser extension (no key enters this device). */
	loginWithExtension = async (): Promise<Identity> => {
		const ext = typeof window !== 'undefined' ? window.nostr : undefined;
		if (!ext) throw new Error('No NIP-07 extension detected');
		const pk = (await ext.getPublicKey()).toLowerCase();
		this.clearRemoteSession();
		this.clearLocalStorageKey();
		const id = buildRemoteIdentity(pk, 'extension');
		this.current = id;
		this.persistRemoteSession({ method: 'extension', pk });
		this.refreshSummaries();
		return id;
	};

	private adoptNip46(signer: Nip46Signer): Identity {
		const pk = signer.connection.userPubkey.toLowerCase();
		const previous = this.nip46Signer;
		this.nip46Signer = signer;
		if (previous && previous !== signer) void previous.close().catch(() => {});
		this.clearLocalStorageKey();
		const id = buildRemoteIdentity(pk, 'nip46');
		this.current = id;
		this.persistRemoteSession({ method: 'nip46', pk, connection: signer.connection });
		this.refreshSummaries();
		return id;
	}

	/** NIP-46 bunker-initiated login (`bunker://` URL or NIP-05 identifier). */
	loginWithBunker = async (input: string, onAuth?: (url: string) => void): Promise<Identity> => {
		const signer = await connectWithBunker(input, { onAuth });
		return this.adoptNip46(signer);
	};

	/** NIP-46 client-initiated login (`nostrconnect://` URI shown as QR). */
	loginWithNostrConnect = async (input: {
		relays: string[];
		onUri: (uri: string) => void;
		signal?: AbortSignal;
		onAuth?: (url: string) => void;
	}): Promise<Identity> => {
		const signer = await connectWithNostrConnect({
			relays: input.relays,
			onUri: input.onUri,
			signal: input.signal,
			options: { onAuth: input.onAuth }
		});
		return this.adoptNip46(signer);
	};

	/** Create a brand-new keypair. */
	create = (): Identity => {
		const skBytes = generateSecretKey();
		const skHex = bytesToHex(skBytes);
		const id = buildIdentity(skHex);
		this.clearRemoteSession();
		this.current = id;
		this.rememberAccount(id.sk, id.profile);
		this.persist();
		return id;
	};

	/** Import an existing private key (nsec1… or 64-char hex). */
	importSecret = (secret: string): Identity => {
		const trimmed = secret.trim();
		let skHex: string;
		if (trimmed.startsWith('nsec1')) {
			const decoded = decode(trimmed);
			if (decoded.type !== 'nsec') throw new Error('Expected an nsec key');
			skHex = bytesToHex(decoded.data as Uint8Array);
		} else if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
			skHex = trimmed.toLowerCase();
		} else {
			throw new Error('Unrecognized key format. Use nsec1… or a 64-char hex secret.');
		}
		const id = buildIdentity(skHex);
		this.clearRemoteSession();
		this.current = id;
		this.rememberAccount(id.sk, id.profile);
		this.persist();
		return id;
	};

	setProfile = (profile: Profile) => {
		if (!this.current) return;
		this.updateAccountProfile(this.current.pk, profile);
		this.persist();
	};

	/** Update a saved account summary after its public metadata was fetched. */
	updateAccountProfile = (pubkey: string, profile: Profile) => {
		if (this.current?.pk === pubkey) {
			this.current = { ...this.current, profile };
			if (this.current.loginMethod === 'local') {
				this.persist();
			} else if (this.remoteSession && this.remoteSession.pk === pubkey) {
				this.persistRemoteSession({ ...this.remoteSession, profile });
			}
		}
		const account = this.storedAccounts().find((item) => buildIdentity(item.sk).pk === pubkey);
		if (!account) return;
		this.persistAccounts(
			this.storedAccounts().map((item) =>
				buildIdentity(item.sk).pk === pubkey ? { ...item, profile } : item
			)
		);
	};

	logout = () => {
		if (!this.current) {
			this.clearRemoteSession();
			if (browser) localStorage.removeItem(STORAGE_KEY);
			this.refreshSummaries();
			return;
		}
		if (this.current.loginMethod === 'extension' || this.current.loginMethod === 'nip46') {
			this.clearRemoteSession();
			this.current = null;
			this.refreshSummaries();
			return;
		}
		this.removeAccount(this.current.pk);
	};

	switchTo = (pubkey: string): Identity => {
		if (!browser) throw new Error('Switching accounts is only available in the browser');
		const account = this.storedAccounts().find((item) => buildIdentity(item.sk).pk === pubkey);
		if (!account) throw new Error('Account not found on this device');
		this.clearRemoteSession();
		const id = buildIdentity(account.sk, account.profile);
		this.current = id;
		this.rememberAccount(id.sk, id.profile);
		this.persist();
		return id;
	};

	removeAccount = (pubkey: string) => {
		if (
			this.current?.pk === pubkey &&
			(this.current.loginMethod === 'extension' || this.current.loginMethod === 'nip46')
		) {
			this.clearRemoteSession();
			this.current = null;
			this.refreshSummaries();
			return;
		}
		const next = this.storedAccounts().filter((item) => buildIdentity(item.sk).pk !== pubkey);
		this.persistAccounts(next);
		if (this.current?.pk === pubkey) {
			this.current = null;
			if (browser) localStorage.removeItem(STORAGE_KEY);
			this.refreshSummaries(next);
		}
	};

	private persist = () => {
		if (!browser || !this.current) return;
		// Remote sessions are persisted separately (never store an empty key here).
		if (!this.current.sk) return;
		// Local-first app: the user opted in to keeping the key on this device.
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ sk: this.current.sk, profile: this.current.profile })
		);
	};

	private storedAccounts(): StoredAccount[] {
		if (!browser) return [];
		try {
			const raw = localStorage.getItem(ACCOUNTS_KEY);
			const parsed = raw ? (JSON.parse(raw) as StoredAccount[]) : [];
			if (!Array.isArray(parsed)) return [];
			const uniqueByPubkey = new Map<string, StoredAccount>();
			for (const item of parsed) {
				if (!item || !/^[0-9a-fA-F]{64}$/.test(item.sk)) continue;
				const normalized = item.sk.toLowerCase();
				const pk = buildIdentity(normalized).pk;
				const existing = uniqueByPubkey.get(pk);
				if (!existing || (item.lastUsedAt ?? 0) >= existing.lastUsedAt) {
					uniqueByPubkey.set(pk, {
						sk: normalized,
						profile: item.profile,
						lastUsedAt: item.lastUsedAt ?? 0
					});
				}
			}
			return [...uniqueByPubkey.values()].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
		} catch {
			return [];
		}
	}

	private persistAccounts(accounts: StoredAccount[]) {
		if (!browser) return;
		localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
		this.refreshSummaries(accounts);
	}

	private rememberAccount(sk: string, profile?: Profile) {
		const now = Math.floor(Date.now() / 1000);
		const nextIdentity = buildIdentity(sk, profile);
		const next = [
			{ sk, profile, lastUsedAt: now },
			...this.storedAccounts().filter((item) => buildIdentity(item.sk).pk !== nextIdentity.pk)
		];
		this.persistAccounts(next);
	}

	private loadAccounts() {
		this.refreshSummaries(this.storedAccounts());
	}

	private refreshSummaries(accounts = this.storedAccounts()) {
		this.accounts = accounts.map((account) => {
			const id = buildIdentity(account.sk, account.profile);
			return {
				pk: id.pk,
				npub: id.npub,
				profile: account.profile,
				lastUsedAt: account.lastUsedAt,
				active: id.pk === this.current?.pk
			};
		});
	}
}

export const identity = new IdentityStore();
