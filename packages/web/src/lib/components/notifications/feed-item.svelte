<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { NewspaperIcon } from 'phosphor-svelte'
	import type { NotificationItem } from '#lib/api.ts'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import {
		isUnread,
		moreCount,
		notificationHref,
	} from '#lib/notifications/feed-rules.ts'
	import { formatUpdated, sourceTitle } from '#lib/reader/text.ts'

	/** One Notification row: a link to its target that reports being opened. */
	let {
		item,
		now,
		onOpen,
	}: {
		item: NotificationItem
		now: number
		onOpen: (item: NotificationItem) => void
	} = $props()
	let unread = $derived(isUnread(item))
	let more = $derived(moreCount(item))
	let sourceName = $derived(
		item.type === 'digest'
			? ''
			: sourceTitle(item.source.feedTitle, item.source.rssLink),
	)
</script>

<a
	href={notificationHref(item)}
	class={[
		'flex min-h-18 items-start gap-3 border-b border-line/55 px-4 py-3 transition-colors duration-(--duration-control) ease-control hover:bg-hover',
		unread && 'bg-accent-soft/40',
	]}
	onclick={() => onOpen(item)}
	data-notification={item.type}
	data-unread={unread}
>
	{#if item.type === 'digest'}
		<span
			class="grid size-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"
			aria-hidden="true"
		>
			<NewspaperIcon size={24} aria-hidden="true" />
		</span>
	{:else}
		<SourceArtwork imageUrl={item.source.imageUrl} kind={item.source.kind} />
	{/if}
	<span class="min-w-0 flex-1">
		{#if item.type === 'new_post'}
			<span
				class={[
					'block text-base leading-snug text-ink',
					unread ? 'font-bold' : 'font-semibold',
				]}
			>
				{item.post.title?.trim() || m.untitledPost}
			</span>
			<span class="mt-0.5 block truncate text-sm text-muted">
				{m.notifyFeed.newPost(sourceName)}
			</span>
		{:else if item.type === 'new_posts_burst'}
			<span
				class={[
					'block text-base leading-snug text-ink',
					unread ? 'font-bold' : 'font-semibold',
				]}
			>
				{m.notifyFeed.burst(sourceName, item.postCount)}
			</span>
			<span class="mt-0.5 block text-sm text-muted">
				{m.notifyFeed.burstDescription}
			</span>
		{:else}
			<span
				class={[
					'block text-base leading-snug text-ink',
					unread ? 'font-bold' : 'font-semibold',
				]}
			>
				{m.notifyFeed.digest(item.digest.frequency)}
			</span>
			<span class="mt-0.5 block text-sm text-muted">
				{m.notifyFeed.digestSummary(item.digest.postCount)}
			</span>
			<ul class="mt-1.5 grid gap-0.5 text-sm text-ink">
				{#each item.digest.titles as title, index (index)}
					<li class="truncate">{title}</li>
				{/each}
			</ul>
			{#if more > 0}
				<span class="mt-0.5 block text-sm font-semibold text-accent">
					{m.notifyFeed.more(more)}
				</span>
			{/if}
		{/if}
		<span class="mt-1 block text-xs font-semibold text-faint">
			{formatUpdated(item.createdAt, now)}
		</span>
	</span>
	{#if unread}
		<span class="mt-1.5 size-2.5 shrink-0 rounded-full bg-accent">
			<span class="sr-only">{m.notifyFeed.unread}</span>
		</span>
	{/if}
</a>
