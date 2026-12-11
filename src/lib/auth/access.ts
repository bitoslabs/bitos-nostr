import { isGuestSettingsSection } from '$lib/settings/sections';

export const STANDALONE_PUBLIC_ROUTES = new Set(['/about', '/privacy', '/terms', '/welcome']);

const PROTECTED_ROUTE_PREFIXES = ['/messages', '/notifications', '/bookmarks', '/zaps'];

export function isStandalonePublicRoute(pathname: string) {
	return STANDALONE_PUBLIC_ROUTES.has(pathname);
}

export function isProtectedRoute(pathname: string) {
	if (pathname === '/profile') return true;
	// Guest-usable settings sections (appearance, media, language, help, about)
	// are open to everyone; account-specific sections still need a key.
	if (pathname === '/settings') return false;
	if (pathname.startsWith('/settings/')) {
		const section = pathname.slice('/settings/'.length).split('/')[0];
		return !isGuestSettingsSection(section);
	}
	return PROTECTED_ROUTE_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
	);
}

export function authMessageForPath(pathname: string) {
	if (pathname === '/messages') {
		return {
			title: 'Messages need your key',
			description:
				'Create or import an nsec to open chats, start calls, and sync your private conversations.'
		};
	}
	if (pathname === '/notifications') {
		return {
			title: 'Notifications are personal',
			description:
				'Sign in with your Nostr key to see mentions, reactions, reposts, follows, and zaps.'
		};
	}
	if (pathname === '/bookmarks') {
		return {
			title: 'Bookmarks are saved on your device',
			description:
				'Load an identity to manage the notes you saved for later and keep them tied to your active account.'
		};
	}
	if (pathname === '/profile') {
		return {
			title: 'Your profile needs login',
			description:
				'Create or import a key to load your own profile, publish metadata, and manage your public identity.'
		};
	}
	if (pathname.startsWith('/settings/')) {
		return {
			title: 'This setting needs your key',
			description:
				'Sign in to manage account, privacy, security, lightning, and notification settings. Appearance, media, language, and help stay open without login.'
		};
	}
	if (pathname === '/zaps') {
		return {
			title: 'Zaps are personal',
			description:
				'Sign in with your Nostr key to see zaps you have received, track sent zaps, and connect a Lightning wallet.'
		};
	}
	return {
		title: 'This area needs login',
		description:
			'Create or import a key to unlock account-specific actions and private data in BitOS.'
	};
}
