/**
 * Reactive mirror of the consent grant.
 *
 * `consent.ts` deliberately holds a plain module variable (it is imported by
 * tests and non-UI code). Svelte cannot track that, so UI reads this mirror
 * instead — it restores once and re-syncs on every grant/revoke/scope change.
 */
import { browser } from '$app/environment';
import {
	coversProvider,
	memeAiConsent,
	onMemeAiConsentChange,
	restoreMemeAiConsent
} from './consent';
import type { MemeAiConsentState } from './consent';

class ConsentMirror {
	state = $state<MemeAiConsentState>(memeAiConsent());

	constructor() {
		if (!browser) return;
		restoreMemeAiConsent();
		this.state = memeAiConsent();
		onMemeAiConsentChange((next) => {
			this.state = next;
		});
	}

	/** Grant covers the given provider right now. */
	covers(providerId: string): boolean {
		return coversProvider(this.state, providerId);
	}
}

export const aiConsent = new ConsentMirror();
