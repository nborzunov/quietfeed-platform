<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Popover } from 'bits-ui'
	import { BellIcon } from 'phosphor-svelte'
	import CountBadge from '#lib/components/count-badge.svelte'
	import FeedPanel from './feed-panel.svelte'
	import MarkAllDialog from './mark-all-dialog.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { menuClass } from '#lib/reader/styles.ts'
	import type { NotificationItem } from '#lib/api.ts'

	/** Desktop bell beside the avatar: unread badge and a dropdown panel. */
	let { triggerClass }: { triggerClass: string } = $props()
	let open = $state(false)
	let now = $state(Date.now())
	function openItem(item: NotificationItem) {
		open = false
		void notificationFeed.open(item)
	}
</script>

<Popover.Root
	bind:open
	onOpenChange={(next) => {
		if (next) now = Date.now()
	}}
>
	<Popover.Trigger
		class={triggerClass}
		aria-label={m.notifyFeed.bell($notificationFeed.unreadCount)}
		data-feed-bell
	>
		<BellIcon size={24} weight={open ? 'fill' : 'regular'} aria-hidden="true" />
		<CountBadge
			count={$notificationFeed.unreadCount}
			label={m.live.unreadNotifications($notificationFeed.unreadCount)}
			tooltip={false}
			class="absolute top-0.5 right-0.5 ring-2 ring-reader"
		/>
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			class="{menuClass} flex h-136 max-h-dvh w-96 flex-col overflow-hidden p-0"
			side="right"
			align="end"
			sideOffset={8}
			collisionPadding={16}
			role="dialog"
			aria-label={m.notifyFeed.title}
		>
			<FeedPanel
				feed={$notificationFeed}
				heading="h2"
				{now}
				onOpen={openItem}
				onMarkAll={() => notificationFeed.requestMarkAll()}
				onLoadMore={() => notificationFeed.loadMore()}
				onRetry={() => notificationFeed.retry()}
			/>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
<MarkAllDialog
	open={$notificationFeed.confirmingMarkAll}
	count={$notificationFeed.unreadCount}
	onCancel={notificationFeed.cancelMarkAll}
	onConfirm={() => void notificationFeed.markAllRead()}
/>
