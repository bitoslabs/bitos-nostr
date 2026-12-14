import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MusicBedRow from './MusicBedRow.svelte';

/**
 * The bed row is the only way to pick background music, and the in-app browser
 * cannot import audio, so the wiring is pinned here: an empty library must say
 * what to do, and with sounds present the picker/level/loop must report what the
 * creator chose.
 */
// `vi.hoisted` keeps the mock factory's dependency above the hoisted vi.mock.
const library = vi.hoisted(() => ({
	list: [
		{ id: 'snd-1', label: 'Lofi loop', durationSec: 12.5 },
		{ id: 'snd-2', label: 'Drum bed', durationSec: 8 }
	] as Array<{ id: string; label: string; durationSec: number }>
}));
vi.mock('$lib/stores/meme-sounds.svelte', () => ({ soundLibrary: library }));

describe('MusicBedRow', () => {
	it('points at the import path when there is nothing to pick', async () => {
		const saved = library.list;
		library.list = [];
		try {
			const screen = await render(MusicBedRow, { onChange: vi.fn() });
			await expect.element(screen.getByText(/Import a sound/i)).toBeVisible();
		} finally {
			library.list = saved;
		}
	});

	it('lists the library and reports a pick', async () => {
		const onChange = vi.fn();
		const screen = await render(MusicBedRow, { onChange });
		const select = screen.getByRole('combobox', { name: 'Music bed sound' });
		await expect.element(select).toBeVisible();
		(select.element() as HTMLSelectElement).value = 'snd-2';
		select.element().dispatchEvent(new Event('change', { bubbles: true }));
		expect(onChange).toHaveBeenCalledWith({ soundId: 'snd-2' });
	});

	it('shows level + loop for the chosen bed and reports changes', async () => {
		const onChange = vi.fn();
		const screen = await render(MusicBedRow, {
			soundId: 'snd-1',
			gain: 0.4,
			loop: true,
			onChange
		});
		const level = screen.getByRole('slider', { name: 'Music bed level' });
		await expect.element(level).toBeVisible();
		await expect.element(screen.getByText('40%')).toBeVisible();
		(level.element() as HTMLInputElement).value = '0.8';
		level.element().dispatchEvent(new Event('input', { bubbles: true }));
		expect(onChange).toHaveBeenCalledWith({ gain: 0.8 });

		const loop = screen.getByRole('switch', { name: 'Loop the music bed' });
		(loop.element() as HTMLElement).click();
		expect(onChange).toHaveBeenCalledWith({ loop: false });
	});

	it('clears the bed', async () => {
		const onChange = vi.fn();
		const screen = await render(MusicBedRow, { soundId: 'snd-1', onChange });
		(screen.getByRole('button', { name: 'Clear' }).element() as HTMLElement).click();
		expect(onChange).toHaveBeenCalledWith({ soundId: null });
	});
});
