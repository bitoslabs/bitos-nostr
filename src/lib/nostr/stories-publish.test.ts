import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('./pool', () => ({
	subscribe: vi.fn(() => () => {}),
	publish: vi.fn(async () => []),
	queryPrimaryFirst: vi.fn(async () => []),
	queryUrls: vi.fn(async () => []),
	queryOnce: vi.fn(async () => [])
}));
vi.mock('./contacts.svelte', () => ({ contacts: { following: [], ensure: vi.fn() } }));
vi.mock('./profiles.svelte', () => ({ profiles: { ensure: vi.fn(), get: () => undefined } }));
vi.mock('$lib/stores/privacy-notification-settings.svelte', () => ({
	privacyNotificationSettings: { state: {} }
}));

import { stories } from './stories.svelte';
import { identity } from './identity.svelte';
import { publish } from './pool';

/**
 * Every other publish path writes the description twice — event-level NIP-31
 * and inside `imeta` (NIP-92). Stories only wrote the imeta line, so clients
 * that read the tag (and our own notification fallback) saw nothing.
 */
describe('story alt tags', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal('localStorage', {
			getItem: vi.fn(() => null),
			setItem: vi.fn(),
			removeItem: vi.fn()
		});
		identity.importSecret('ab'.repeat(32));
	});

	afterEach(() => vi.unstubAllGlobals());

	it('writes the event-level NIP-31 tag and the imeta line', async () => {
		await stories.publish('gm', ['https://cdn.example.com/pic.png'], undefined, {
			alt: 'A cat asleep on a keyboard.'
		});
		const event = vi.mocked(publish).mock.calls.at(-1)![0];
		expect(event.tags).toContainEqual(['alt', 'A cat asleep on a keyboard.']);
		const imeta = event.tags.find((tag) => tag[0] === 'imeta');
		expect(imeta).toContain('alt A cat asleep on a keyboard.');
	});
});
