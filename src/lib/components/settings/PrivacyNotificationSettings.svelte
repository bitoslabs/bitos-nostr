<script lang="ts">
	import Icon from '$lib/components/ui/Icon.svelte';
	import SectionCard from '$lib/components/settings/SectionCard.svelte';
	import type { SettingsSectionKey } from '$lib/settings/sections';
	import { profiles } from '$lib/nostr/profiles.svelte';
	import { blocks } from '$lib/stores/blocks.svelte';
	import { privacyNotificationSettings } from '$lib/stores/privacy-notification-settings.svelte';
	import { shortKey } from '$lib/utils/format';

	type Props = {
		section: Extract<SettingsSectionKey, 'privacy' | 'notifications'>;
	};

	let { section }: Props = $props();

	const privacyItems = [
		['privateAcc', 'Private account', 'Only approved followers can see your posts'],
		[
			'includeClientTag',
			'Show BitOS as the client',
			'Add optional BitOS attribution to public events'
		],
		['activity', 'Activity status', "Show when you're active"],
		['readReceipts', 'Read receipts', 'Let others know you saw their messages'],
		[
			'hideSensitiveMedia',
			'Hide sensitive media',
			'Apply a glass/blur cover to media marked by warning tags or metadata'
		],
		[
			'sensitiveReason',
			'Show warning reason',
			'Show details such as “Graphic violence” or “Spoilers” when available'
		],
		[
			'storyViewReceipts',
			'Story view receipts',
			'Off by default — when on, let story authors know you viewed their story (sent once per story)'
		]
	] as const;

	const notificationItems = [
		[
			'likes',
			'i-lucide-heart',
			'text-[var(--ui-link)]',
			'Likes and reactions',
			'When someone likes your post'
		],
		[
			'comments',
			'i-lucide-message-circle',
			'text-[var(--tone-success-text)]',
			'Comments',
			'When someone comments on your post'
		],
		[
			'followers',
			'i-lucide-user-plus',
			'text-warm-500',
			'New followers',
			'When you get a new follower'
		],
		[
			'dms',
			'i-lucide-send',
			'text-[var(--ui-link)]',
			'Direct messages',
			'When you receive a message'
		],
		[
			'mentions',
			'i-lucide-at-sign',
			'text-[var(--tone-success-text)]',
			'Mentions',
			'When someone mentions you'
		]
	] as const;

	const blockedPubkeys = $derived([...blocks.blocked]);

	$effect(() => {
		if (blockedPubkeys.length) profiles.ensure(blockedPubkeys);
	});
</script>

{#if section === 'privacy'}
	<h2 class="mb-1 font-display text-[24px] font-extrabold">Privacy</h2>
	<p class="mb-6 text-[13px] text-[var(--ui-text-muted)]">
		Control who can see and interact with your content
	</p>
	<SectionCard title="Account privacy" class="mb-5">
		<div class="space-y-3">
			{#each privacyItems as [k, title, desc] (k)}
				<div
					class="flex items-center justify-between {k !== 'privateAcc'
						? 'border-t border-[var(--ui-border-muted)] pt-3'
						: ''}"
				>
					<div>
						<p class="text-[13.5px] font-semibold">{title}</p>
						<p class="text-[11px] text-[var(--ui-text-muted)]">{desc}</p>
					</div>
					<button
						type="button"
						class="toggle {privacyNotificationSettings.state[k] ? 'on' : ''}"
						aria-label={title}
						aria-pressed={privacyNotificationSettings.state[k]}
						onclick={() => privacyNotificationSettings.toggle(k)}
					></button>
				</div>
			{/each}
		</div>
	</SectionCard>
	<SectionCard title="Interactions">
		<div class="space-y-3">
			<div class="flex items-center justify-between">
				<div>
					<p class="text-[13.5px] font-semibold">Who can message you</p>
					<p class="text-[11px] text-[var(--ui-text-muted)]">Everyone, followers, or no one</p>
				</div>
				<select
					class="rounded-lg bg-[var(--ui-bg-muted)] px-3 py-1.5 text-[12px] font-semibold outline-none"
					value={privacyNotificationSettings.state.messagePermission}
					onchange={(e) =>
						privacyNotificationSettings.setMessagePermission(
							(e.currentTarget as HTMLSelectElement).value as 'followers' | 'everyone' | 'none'
						)}
					><option value="followers">Followers</option><option value="everyone">Everyone</option
					><option value="none">No one</option></select
				>
			</div>
			<div class="flex items-center justify-between border-t border-[var(--ui-border-muted)] pt-3">
				<div>
					<p class="text-[13.5px] font-semibold">Who can comment on posts</p>
					<p class="text-[11px] text-[var(--ui-text-muted)]">Control who can leave comments</p>
				</div>
				<select
					class="rounded-lg bg-[var(--ui-bg-muted)] px-3 py-1.5 text-[12px] font-semibold outline-none"
					value={privacyNotificationSettings.state.commentPermission}
					onchange={(e) =>
						privacyNotificationSettings.setCommentPermission(
							(e.currentTarget as HTMLSelectElement).value as 'everyone' | 'followers' | 'friends'
						)}
					><option value="everyone">Everyone</option><option value="followers">Followers</option
					><option value="friends">Friends</option></select
				>
			</div>
			<div class="flex items-center justify-between border-t border-[var(--ui-border-muted)] pt-3">
				<div>
					<p class="text-[13.5px] font-semibold">Story sharing</p>
					<p class="text-[11px] text-[var(--ui-text-muted)]">Allow others to share your stories</p>
				</div>
				<button
					type="button"
					class="toggle {privacyNotificationSettings.state.storyShare ? 'on' : ''}"
					aria-label="Story sharing"
					aria-pressed={privacyNotificationSettings.state.storyShare}
					onclick={() => privacyNotificationSettings.toggle('storyShare')}
				></button>
			</div>
		</div>
	</SectionCard>
	<SectionCard title="Blocked users" class="mt-5">
		{#if blockedPubkeys.length}
			<div class="space-y-3">
				{#each blockedPubkeys as pubkey (pubkey)}
					{@const profile = profiles.get(pubkey)}
					<div
						class="flex items-center justify-between gap-3 {pubkey !== blockedPubkeys[0]
							? 'border-t border-[var(--ui-border-muted)] pt-3'
							: ''}"
					>
						<div class="min-w-0">
							<p class="truncate text-[13.5px] font-semibold">
								{profile?.display_name || profile?.name || shortKey(pubkey)}
							</p>
							<p class="truncate font-mono text-[11px] text-[var(--ui-text-muted)]">
								{shortKey(pubkey, 10, 8)}
							</p>
						</div>
						<button
							type="button"
							onclick={() => blocks.unblock(pubkey)}
							class="shrink-0 rounded-lg border border-[var(--ui-border-muted)] px-3 py-1.5 text-[12px] font-bold text-[var(--ui-text-muted)] transition hover:border-primary-500 hover:text-[var(--ui-link)]"
						>
							Unblock
						</button>
					</div>
				{/each}
			</div>
		{:else}
			<p class="text-[13px] text-[var(--ui-text-muted)]">No blocked users.</p>
		{/if}
	</SectionCard>
{/if}

{#if section === 'notifications'}
	<h2 class="mb-1 font-display text-[24px] font-extrabold">Notifications</h2>
	<p class="mb-6 text-[13px] text-[var(--ui-text-muted)]">
		Choose what you want to be notified about
	</p>
	<SectionCard title="Push notifications" class="mb-5">
		<div class="space-y-3">
			{#each notificationItems as [k, ic, col, title, desc] (k)}
				<div
					class="flex items-center justify-between {k !== 'likes'
						? 'border-t border-[var(--ui-border-muted)] pt-3'
						: ''}"
				>
					<div class="flex items-center gap-3">
						<div class="hex-clip grid size-9 shrink-0 place-items-center bg-current/10">
							<Icon name={ic} class="size-4 {col}" />
						</div>
						<div>
							<p class="text-[13.5px] font-semibold">{title}</p>
							<p class="text-[11px] text-[var(--ui-text-muted)]">{desc}</p>
						</div>
					</div>
					<button
						type="button"
						class="toggle {privacyNotificationSettings.state[k] ? 'on' : ''}"
						aria-label={title}
						aria-pressed={privacyNotificationSettings.state[k]}
						onclick={() => privacyNotificationSettings.toggle(k)}
					></button>
				</div>
			{/each}
		</div>
	</SectionCard>
{/if}
