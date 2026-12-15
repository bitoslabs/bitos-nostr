/**
 * NIP-46 remote signer ("bunker") support.
 *
 * The private key never reaches this app. A disposable client keypair talks
 * NIP-44-encrypted JSON-RPC to the remote signer over kind 24133 events.
 * Two connection flows are supported (mirroring bnos-svelte):
 *
 *  - Bunker-initiated — paste a `bunker://` URL (or NIP-05 identifier).
 *  - Client-initiated — generate a `nostrconnect://` URI, show it as a QR
 *    code, and wait for a signer app to approve it.
 */
import { generateSecretKey, getPublicKey, type Event, type EventTemplate } from 'nostr-tools/pure';
import {
	BunkerSigner,
	createNostrConnectURI,
	parseBunkerInput,
	type BunkerPointer
} from 'nostr-tools/nip46';
import { SimplePool } from 'nostr-tools/pool';
import { bytesToHex, hexToBytes } from '$lib/nostr/hex';

/** Everything needed to rebuild a NIP-46 session after a reload. */
export interface Nip46Connection {
	bunker: BunkerPointer;
	/** Hex-encoded disposable client secret key. */
	clientSecretKey: string;
	/** Hex-encoded user (signer) public key. */
	userPubkey: string;
}

export interface Nip46ConnectOptions {
	pool?: SimplePool;
	/** Called when the signer asks the user to approve in another window. */
	onAuth?: (url: string) => void;
}

const CLIENT_METADATA = { name: 'BitOS', url: 'https://bitos.space' };

function randomHex(bytes = 16): string {
	const data = new Uint8Array(bytes);
	crypto.getRandomValues(data);
	return bytesToHex(data);
}

/** A signer backed by a remote NIP-46 bunker. */
export class Nip46Signer {
	readonly kind = 'nip46' as const;

	constructor(
		private readonly bunker: BunkerSigner,
		readonly connection: Nip46Connection
	) {}

	getPublicKey(): Promise<string> {
		return Promise.resolve(this.connection.userPubkey);
	}

	async sign(template: EventTemplate): Promise<Event> {
		return this.bunker.signEvent(template);
	}

	async isAvailable(): Promise<boolean> {
		return true;
	}

	nip44Encrypt(peerHex: string, plaintext: string): Promise<string> {
		return this.bunker.nip44Encrypt(peerHex, plaintext);
	}

	nip44Decrypt(peerHex: string, ciphertext: string): Promise<string> {
		return this.bunker.nip44Decrypt(peerHex, ciphertext);
	}

	/** Returns 'ok', 'timeout' or 'rejected' (see bnos-svelte checkConnection). */
	async checkConnection(timeoutMs = 4000): Promise<'ok' | 'timeout' | 'rejected'> {
		let timedOut = false;
		try {
			await Promise.race([
				this.bunker.ping(),
				new Promise<never>((_, reject) => {
					setTimeout(() => {
						timedOut = true;
						reject(new Error('Remote signer did not respond'));
					}, timeoutMs);
				})
			]);
			return 'ok';
		} catch {
			return timedOut ? 'timeout' : 'rejected';
		}
	}

	async close(): Promise<void> {
		await this.bunker.close();
	}
}

/** Rebuild a signer from a persisted connection (no re-approval needed). */
export function restoreNip46Signer(
	connection: Nip46Connection,
	options: Nip46ConnectOptions = {}
): Nip46Signer {
	const bunker = BunkerSigner.fromBunker(
		hexToBytes(connection.clientSecretKey),
		connection.bunker,
		{
			pool: options.pool,
			onauth: options.onAuth
		}
	);
	return new Nip46Signer(bunker, connection);
}

/** Bunker-initiated login: parse a `bunker://` URL (or NIP-05) and connect. */
export async function connectWithBunker(
	input: string,
	options: Nip46ConnectOptions = {}
): Promise<Nip46Signer> {
	const bunkerPointer = await parseBunkerInput(input.trim());
	if (!bunkerPointer) {
		throw new Error('That is not a valid bunker:// URL or NIP-05 identifier.');
	}

	const clientSecretKey = generateSecretKey();
	const bunker = BunkerSigner.fromBunker(clientSecretKey, bunkerPointer, {
		pool: options.pool,
		onauth: options.onAuth
	});

	try {
		await bunker.connect(CLIENT_METADATA);
		const userPubkey = (await bunker.getPublicKey()).toLowerCase();
		const connection: Nip46Connection = {
			bunker: bunker.bp,
			clientSecretKey: bytesToHex(clientSecretKey),
			userPubkey
		};
		return new Nip46Signer(bunker, connection);
	} catch (error) {
		await bunker.close();
		throw error;
	}
}

/**
 * Client-initiated login: generate a `nostrconnect://` URI, hand it to the UI
 * (QR code / link), and resolve once a signer app approves it.
 */
export async function connectWithNostrConnect(input: {
	relays: string[];
	onUri: (uri: string) => void;
	signal?: AbortSignal;
	options?: Nip46ConnectOptions;
}): Promise<Nip46Signer> {
	const relays = input.relays.filter(Boolean);
	if (!relays.length) throw new Error('Add at least one relay before connecting a signer app.');

	const clientSecretKey = generateSecretKey();
	const clientPubkey = getPublicKey(clientSecretKey);
	const secret = randomHex(16);
	const uri = createNostrConnectURI({
		clientPubkey,
		relays,
		secret,
		...CLIENT_METADATA
	});

	input.onUri(uri);

	const bunker = await BunkerSigner.fromURI(
		clientSecretKey,
		uri,
		{ pool: input.options?.pool, onauth: input.options?.onAuth },
		input.signal ?? 180_000
	);

	const userPubkey = (await bunker.getPublicKey()).toLowerCase();
	const connection: Nip46Connection = {
		bunker: bunker.bp,
		clientSecretKey: bytesToHex(clientSecretKey),
		userPubkey
	};
	return new Nip46Signer(bunker, connection);
}
