/**
 * NostrSigner — plan §18 authentication seam.
 *
 * Services/controllers sign through this interface and never touch raw key
 * material (`nostr_nsec` / `identity.current.sk`) themselves. Three
 * implementations back the active account:
 *
 *  - LocalSigner     — the built-in localStorage key (default).
 *  - ExtensionSigner — NIP-07 browser extension (window.nostr).
 *  - Nip46Signer     — remote NIP-46 bunker / signer app (see ./nip46).
 */
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import type { Event } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes } from '$lib/nostr/hex';
import { identity } from '$lib/nostr/identity.svelte';

/** Minimal NIP-07 shape this app relies on. */
export interface Nip07Provider {
	getPublicKey(): Promise<string>;
	signEvent(event: UnsignedEvent): Promise<Event>;
}

declare global {
	interface Window {
		nostr?: Nip07Provider;
	}
}

export function getNip07(): Nip07Provider | null {
	if (typeof window === 'undefined') return null;
	return window.nostr ?? null;
}

export function hasNip07Extension(): boolean {
	return !!getNip07();
}

/** Minimal unsigned shape handed to a signer (nostr-tools EventTemplate). */
export type UnsignedEvent = Parameters<typeof finalizeEvent>[0];

export interface NostrSigner {
	/** Pubkey (hex) this signer will authorize events as. */
	getPublicKey(): Promise<string>;
	/** Sign an unsigned event, returning a fully authorized Nostr event. */
	sign(event: UnsignedEvent): Promise<Event>;
	/** Whether the signer can sign right now (identity loaded, bunker up…). */
	isAvailable(): Promise<boolean>;
}

/**
 * Local signer over the built-in identity store (current flow, kept for
 * compatibility). Reads the key at call time — never cached — so account
 * switches and logout take effect immediately.
 */
export class LocalSigner implements NostrSigner {
	async getPublicKey(): Promise<string> {
		const id = identity.current;
		if (!id) throw new Error('No identity — create or import a key first');
		return id.pk;
	}

	async sign(unsigned: UnsignedEvent): Promise<Event> {
		const id = identity.current;
		if (!id) throw new Error('No identity — create or import a key first');
		if (!id.sk) {
			throw new Error('No local private key — this session signs through a remote signer');
		}
		return finalizeEvent(unsigned, hexToBytes(id.sk));
	}

	async isAvailable(): Promise<boolean> {
		return !!identity.current?.sk;
	}
}

/** NIP-07 browser-extension signer (keys stay in the extension). */
export class ExtensionSigner implements NostrSigner {
	async getPublicKey(): Promise<string> {
		const ext = getNip07();
		if (!ext) throw new Error('No NIP-07 extension detected');
		return (await ext.getPublicKey()).toLowerCase();
	}

	async sign(unsigned: UnsignedEvent): Promise<Event> {
		const ext = getNip07();
		if (!ext) throw new Error('No NIP-07 extension detected');
		return ext.signEvent(unsigned);
	}

	async isAvailable(): Promise<boolean> {
		return !!getNip07();
	}
}

/** Deterministic signer for tests — fixed key, never shipped with production. */
export class TestSigner implements NostrSigner {
	readonly pubkey: string;

	constructor(secretHex: string) {
		if (!/^[0-9a-fA-F]{64}$/.test(secretHex)) throw new Error('Expected 64-char hex secret');
		const normalized = secretHex.toLowerCase();
		this.pubkey = getPublicKey(hexToBytes(normalized));
		this.secret = normalized;
	}

	private secret: string;

	async getPublicKey(): Promise<string> {
		return this.pubkey;
	}

	async sign(unsigned: UnsignedEvent): Promise<Event> {
		return finalizeEvent(unsigned, hexToBytes(this.secret));
	}

	async isAvailable(): Promise<boolean> {
		return true;
	}
}

/**
 * The signer for the active account. Single seam deciding which
 * implementation is returned for the current login method.
 */
export function activeSigner(): NostrSigner {
	const id = identity.current;
	if (id?.loginMethod === 'extension') return new ExtensionSigner();
	if (id?.loginMethod === 'nip46' && identity.nip46Signer) return identity.nip46Signer;
	return new LocalSigner();
}

/** Convenience for call sites that still validate hex pubkeys inline. */
export function pubkeyOf(event: Event): string {
	return event.pubkey;
}

/** Test/verification helper: hex-encode raw bytes (re-exported for symmetry). */
export { bytesToHex };

/* ---------- PoW-aware signing (CORE-006b) ---------------------------------- */

/**
 * Sign a (possibly pre-mined) unsigned event through a NostrSigner.
 *
 * NIP-13 mining commits to the full serialized event — including the `pubkey`
 * field — before the signature exists, so PoW flows need the signer's pubkey
 * up front (`getPublicKey`), then hand the mined template to `sign`.
 *
 * Throws when the miner's `pubkey` doesn't match the signer's: that means the
 * active account changed between mining and signing, and publishing would
 * attribute one key's proof-of-work to another account.
 */
export async function signMined(unsigned: UnsignedEvent, signer = activeSigner()): Promise<Event> {
	const [event, expectedPubkey] = await Promise.all([signer.sign(unsigned), signer.getPublicKey()]);
	if (event.pubkey !== expectedPubkey) {
		throw new Error(
			'Signer pubkey changed during publish — aborting to avoid attributing work to another account'
		);
	}
	return event;
}
