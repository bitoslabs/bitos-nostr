import { describe, expect, it } from 'vitest';
import { authMessageForPath, isProtectedRoute, isStandalonePublicRoute } from './access';
import {
	defaultSettingsSection,
	isGuestSettingsSection,
	guestSettingsSections,
	mobileSettingsGroups
} from '$lib/settings/sections';

describe('isProtectedRoute', () => {
	it('keeps account-specific areas behind a key', () => {
		expect(isProtectedRoute('/messages')).toBe(true);
		expect(isProtectedRoute('/notifications')).toBe(true);
		expect(isProtectedRoute('/bookmarks')).toBe(true);
		expect(isProtectedRoute('/zaps')).toBe(true);
		expect(isProtectedRoute('/profile')).toBe(true);
		expect(isProtectedRoute('/settings/account')).toBe(true);
		expect(isProtectedRoute('/settings/privacy')).toBe(true);
		expect(isProtectedRoute('/settings/security')).toBe(true);
	});

	it('opens device-local settings sections to guests', () => {
		expect(isProtectedRoute('/settings')).toBe(false);
		expect(isProtectedRoute('/settings/appearance')).toBe(false);
		expect(isProtectedRoute('/settings/media')).toBe(false);
		expect(isProtectedRoute('/settings/language')).toBe(false);
		expect(isProtectedRoute('/settings/help')).toBe(false);
		expect(isProtectedRoute('/settings/about')).toBe(false);
	});

	it('treats unknown settings sections as protected', () => {
		expect(isProtectedRoute('/settings/nope')).toBe(true);
	});

	it('keeps standalone legal routes public', () => {
		expect(isStandalonePublicRoute('/about')).toBe(true);
		expect(isStandalonePublicRoute('/settings')).toBe(false);
	});
});

describe('settings sections', () => {
	it('marks only device-local sections as guest-safe', () => {
		expect(guestSettingsSections.map((section) => section.key)).toEqual([
			'appearance',
			'algorithm',
			'ai',
			'media',
			'language',
			'help',
			'about'
		]);
		expect(isGuestSettingsSection('appearance')).toBe(true);
		expect(isGuestSettingsSection('ai')).toBe(true);
		expect(isGuestSettingsSection('account')).toBe(false);
	});

	it('defaults guests to appearance and members to account', () => {
		expect(defaultSettingsSection(false)).toBe('appearance');
		expect(defaultSettingsSection(true)).toBe('account');
	});

	it('filters the mobile index for guests', () => {
		const guestKeys = mobileSettingsGroups(false).flatMap((group) =>
			group.items.map((item) => item.key)
		);
		expect(guestKeys).not.toContain('account');
		expect(guestKeys).not.toContain('privacy');
		expect(guestKeys).toContain('appearance');
	});
});

describe('authMessageForPath', () => {
	it('explains guest-usable settings when a key-only one is opened', () => {
		const message = authMessageForPath('/settings/security');
		expect(message.title).toBe('This setting needs your key');
		expect(message.description).toContain('Appearance');
	});
});
