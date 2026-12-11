import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MemeStudioFooter from './MemeStudioFooter.svelte';

/**
 * Publish gating: a signed-out creator can still export, but the primary CTA
 * must be a sign-in link — it used to be a button that failed *after* the
 * render. The label logic also depends on the destinations, so both branches
 * are pinned here (the studio itself is exercised in the browser suites).
 */
const base = {
	captionCount: 0,
	kindLabel: 'Video meme',
	mediaKind: 'video' as const,
	width: 360,
	height: 360,
	mediaLoaded: true,
	busy: false,
	canPost: true,
	progressLabel: '',
	progress: 0,
	phase: 'idle' as const,
	destinations: ['bitz' as const],
	exportFormat: 'auto' as const,
	outputFormatLabel: 'Video' as const,
	videoExportSupported: true,
	onFormat: vi.fn(),
	onCancel: vi.fn(),
	onExport: vi.fn(),
	onPublish: vi.fn()
};

describe('MemeStudioFooter — publish gating', () => {
	it('offers a sign-in link instead of publishing for guests', async () => {
		const screen = await render(MemeStudioFooter, { ...base, signedIn: false });
		const link = screen.getByRole('link', { name: /Sign in to publish/i });
		await expect.element(link).toBeVisible();
		expect(link.element().getAttribute('href')).toBe('/welcome');
		expect(screen.container.textContent).not.toContain('Publish Video meme');
		// Export stays available so a guest can still finish locally.
		await expect.element(screen.getByRole('button', { name: 'Export Video' })).toBeVisible();
	});

	it('publishes for a signed-in creator', async () => {
		const onPublish = vi.fn();
		const screen = await render(MemeStudioFooter, { ...base, signedIn: true, onPublish });
		const publish = screen.getByRole('button', { name: 'Publish Video meme' });
		await expect.element(publish).toBeVisible();
		(publish.element() as HTMLElement).click();
		expect(onPublish).toHaveBeenCalledTimes(1);
	});

	it('labels the CTA by destination count', async () => {
		const screen = await render(MemeStudioFooter, {
			...base,
			signedIn: true,
			destinations: ['bitz', 'story', 'note']
		});
		await expect.element(screen.getByRole('button', { name: 'Publish to 3 places' })).toBeVisible();
	});

	it('disables publishing while the meme is not publishable', async () => {
		const screen = await render(MemeStudioFooter, { ...base, signedIn: true, canPost: false });
		await expect.element(screen.getByRole('button', { name: 'Publish Video meme' })).toBeDisabled();
	});
});
