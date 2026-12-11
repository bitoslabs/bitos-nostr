import { browser } from '$app/environment';

/**
 * Proof-of-Work preferences, persisted to localStorage.
 *
 * The last difficulty the user actually published with becomes the starting
 * point for every composer (post, reply, …) so the slider does not have to be
 * re-set each time. Reactions stay instant (difficulty 0) unless a relay
 * mandates more via NIP-11 `min_pow_difficulty`.
 */
export const POW_PREFS_KEY = 'bitos:pow-prefs';

export interface PowPrefsState {
	/** Difficulty (leading zero bits) of the last successfully published mined event. */
	lastDifficulty: number;
	/** Whether PoW controls are initially visible in composers. Always false on reload. */
	showPanelByDefault: boolean;
	/** Hashrate (H/s) measured while mining on this device — powers the PoW
	 * panel's time estimates. 0 = never mined here (panel falls back to a
	 * typical browser-worker rate). */
	lastHashrate: number;
}

export const POW_PREFS_DEFAULTS: PowPrefsState = {
	lastDifficulty: 0,
	showPanelByDefault: false,
	lastHashrate: 0
};

const clamp = (bits: number) => Math.min(32, Math.max(0, Math.round(bits)));

/** Fallback hashrate (H/s) for time estimates before this device has ever
 * mined — typical for a browser Web Worker on a mid-range laptop. */
export const ASSUMED_HASHRATE = 500_000;

/** Named effort bands covering every difficulty 1–32, so any control that
 * exposes bits can still speak in human ranks (Trace → Max). Shared by the
 * PoW panel, composer toolbars and the meme studio so labels never drift. */
export const POW_TIERS = [
	{ min: 1, max: 5, label: 'Trace', icon: 'i-lucide-shield' },
	{ min: 6, max: 9, label: 'Light', icon: 'i-lucide-shield' },
	{ min: 10, max: 13, label: 'Steady', icon: 'i-lucide-shield' },
	{ min: 14, max: 17, label: 'Solid', icon: 'i-lucide-shield' },
	{ min: 18, max: 19, label: 'Strong', icon: 'i-lucide-shield-check' },
	{ min: 20, max: 23, label: 'Shielded', icon: 'i-lucide-shield-check' },
	{ min: 24, max: 27, label: 'Forged', icon: 'i-lucide-pickaxe' },
	{ min: 28, max: 32, label: 'Max', icon: 'i-lucide-gem' }
] as const;

class PowPrefsStore {
	state = $state<PowPrefsState>({ ...POW_PREFS_DEFAULTS });

	constructor() {
		this.load();
	}

	load = () => {
		if (!browser) return;
		try {
			const raw = localStorage.getItem(POW_PREFS_KEY);
			if (raw) {
				const parsed = JSON.parse(raw) as Partial<PowPrefsState>;
				this.state = {
					lastDifficulty: clamp(Number(parsed.lastDifficulty ?? 0)),
					// PoW is opt-in for each new composer. Ignore an older saved value so
					// a panel left open in a previous post never reopens after refresh.
					showPanelByDefault: false,
					lastHashrate: Math.max(0, Number(parsed.lastHashrate ?? 0)) || 0
				};
			}
		} catch {
			/* ignore malformed storage */
		}
	};

	private persist = () => {
		if (!browser) return;
		try {
			localStorage.setItem(POW_PREFS_KEY, JSON.stringify(this.state));
		} catch {
			/* storage full / private mode — prefs stay in-memory */
		}
	};

	/** Remember the difficulty of a successful publish (0 = PoW off). */
	remember = (difficulty: number) => {
		this.state = { ...this.state, lastDifficulty: clamp(difficulty) };
		this.persist();
	};

	/** Live hashrate during a mining run — updates in-memory state only
	 * (fires ~7×/s from the worker) so localStorage stays quiet. */
	noteHashrate = (rate: number) => {
		if (!Number.isFinite(rate) || rate <= 0) return;
		// Ignore small jitter so dependent UI does not re-render every tick.
		if (Math.abs(rate - this.state.lastHashrate) / rate < 0.05) return;
		this.state = { ...this.state, lastHashrate: rate };
	};

	/** Persist the final measured hashrate once a run settles (published or
	 * cancelled) — calibrates future time estimates for this device. */
	rememberHashrate = (rate: number) => {
		if (!Number.isFinite(rate) || rate <= 0) return;
		this.state = { ...this.state, lastHashrate: rate };
		this.persist();
	};

	rememberPanelVisibility = (_visible: boolean) => {
		void _visible;
		// Keep the persisted value false too, including for existing preferences.
		this.state = { ...this.state, showPanelByDefault: false };
		this.persist();
	};
}

export const powPrefs = new PowPrefsStore();

/** Tier for a difficulty (null when mining is off). */
export function powTierFor(bits: number) {
	return bits > 0 ? (POW_TIERS.find((tier) => bits >= tier.min && bits <= tier.max) ?? null) : null;
}

/** Device-calibrated time estimate (ms) for mining `bits`. Pass an explicit
 * `rate` to override the stored measurement (used by tests). */
export function powEstimateMs(bits: number, rate?: number): number {
	if (bits <= 0) return 0;
	const measured = rate ?? powPrefs.state.lastHashrate;
	const hashrate = Number.isFinite(measured) && measured > 0 ? measured : ASSUMED_HASHRATE;
	return (2 ** bits / hashrate) * 1000;
}

/** Human time estimate: 'instant' | 'under 1 s' | '≈ 35 s' | '≈ 3 min' | '≈ 2 h'. */
export function powEstimateLabel(bits: number, rate?: number): string {
	const ms = powEstimateMs(bits, rate);
	if (ms <= 0) return 'instant';
	const s = ms / 1000;
	if (s < 1) return 'under 1 s';
	if (s < 60) return `≈ ${Math.round(s)} s`;
	if (s < 3600) {
		const m = Math.max(1, Math.round(s / 60));
		return `≈ ${m} min`;
	}
	const h = Math.floor(s / 3600);
	return `≈ ${h} h ${Math.floor((s % 3600) / 60)} min`;
}
