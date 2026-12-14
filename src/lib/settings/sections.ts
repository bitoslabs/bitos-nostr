/**
 * Settings sections.
 * - `tint`: iOS-style saturated color used for the mobile index icon tiles.
 * - `group`: controls how rows are clustered in the iOS mobile index.
 *     • hero        → rendered as the large profile row (Account)
 *     • preferences → Privacy / Notifications / Appearance
 *     • content     → Security / Media / Language
 *     • support     → Help / About
 * - `guest`: usable without an identity (device-local preferences only).
 */
export const settingsSections = [
	{
		key: 'account',
		label: 'Account',
		icon: 'i-lucide-user',
		tint: '#2F95F6',
		group: 'hero',
		guest: false
	},
	{
		key: 'lightning',
		label: 'Lightning',
		icon: 'i-lucide-zap',
		tint: '#FF9500',
		group: 'preferences',
		guest: false
	},
	{
		key: 'privacy',
		label: 'Privacy',
		icon: 'i-lucide-lock',
		tint: '#5856D6',
		group: 'preferences',
		guest: false
	},
	{
		key: 'notifications',
		label: 'Notifications',
		icon: 'i-lucide-bell',
		tint: '#FF3B30',
		group: 'preferences',
		guest: false
	},
	{
		key: 'appearance',
		label: 'Appearance',
		icon: 'i-lucide-palette',
		tint: '#FF2D92',
		group: 'preferences',
		guest: true
	},
	{
		key: 'algorithm',
		label: 'Algorithm',
		icon: 'i-lucide-wand-sparkles',
		tint: '#BF5AF2',
		group: 'preferences',
		guest: true
	},
	{
		key: 'ai',
		label: 'Studio AI',
		icon: 'i-lucide-sparkles',
		tint: '#AF52DE',
		group: 'preferences',
		// Device-local consent/preferences; the built-in provider asks for a sign-in itself.
		guest: true
	},
	{
		key: 'developer',
		label: 'Developer',
		icon: 'i-lucide-key-round',
		tint: '#0EA5E9',
		group: 'content',
		guest: false
	},
	{
		key: 'security',
		label: 'Security & Relay',
		icon: 'i-lucide-shield-check',
		tint: '#FF9500',
		group: 'content',
		guest: false
	},
	{
		key: 'media',
		label: 'Media & Uploads',
		icon: 'i-lucide-cloud-upload',
		tint: '#34C759',
		group: 'content',
		guest: true
	},
	{
		key: 'language',
		label: 'Language & Region',
		icon: 'i-lucide-languages',
		tint: '#5AC8FA',
		group: 'content',
		guest: true
	},
	{
		key: 'help',
		label: 'Help & Support',
		icon: 'i-lucide-circle-help',
		tint: '#32ADE6',
		group: 'support',
		guest: true
	},
	{
		key: 'about',
		label: 'About',
		icon: 'i-lucide-info',
		tint: '#8E8E93',
		group: 'support',
		guest: true
	}
] as const;

export type SettingsSectionKey = (typeof settingsSections)[number]['key'];

/** Sections a signed-out visitor may open (device-local preferences). */
export const guestSettingsSections = settingsSections.filter((section) => section.guest);
export type GuestSettingsSectionKey = Extract<
	SettingsSectionKey,
	'appearance' | 'algorithm' | 'ai' | 'media' | 'language' | 'help' | 'about'
>;

export function isSettingsSectionKey(value: string | undefined): value is SettingsSectionKey {
	return settingsSections.some((section) => section.key === value);
}

export function isGuestSettingsSection(
	value: string | undefined
): value is GuestSettingsSectionKey {
	return guestSettingsSections.some((section) => section.key === value);
}

/** Default section for the bare `/settings` route. */
export function defaultSettingsSection(hasIdentity: boolean): SettingsSectionKey {
	return hasIdentity ? 'account' : 'appearance';
}

/** Ordered group definitions for the iOS mobile settings index. */
export const settingsGroupOrder: { id: string; label: string }[] = [
	{ id: 'preferences', label: '' },
	{ id: 'content', label: '' },
	{ id: 'support', label: 'Support' }
];

/** Build the grouped structure used by the mobile index. */
export function mobileSettingsGroups(hasIdentity = true) {
	return settingsGroupOrder.map((g) => ({
		...g,
		items: settingsSections.filter((s) => s.group === g.id && (hasIdentity || s.guest))
	}));
}
