<script lang="ts">
	import { tick } from 'svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import NotifyPopover from './notify-popover.svelte'
	import type { MoveTarget } from '#lib/topics/tree.ts'
	import type { Channels, NotifyChange } from '#lib/notifications/rules.ts'

	/** A Source row's menu: Notifications (opens the Notify popover), muting and Unsubscribe. */
	let {
		label,
		sourceName,
		notify,
		email,
		push,
		channels,
		disabled,
		onNotifyChange,
		onUnsubscribe,
		move,
		onMute,
		hideShorts,
		onHideShorts,
	}: {
		label: string
		sourceName: string
		notify: boolean
		email: boolean
		push: boolean
		/** The global channels. */
		channels: Channels
		disabled: boolean
		onNotifyChange: (change: NotifyChange) => void
		onUnsubscribe: () => void
		/** Move to… a Topic (the Subscriptions column). */
		move?: {
			targets: MoveTarget[]
			onMove: (parentId: string | null) => void
			onNewTopic: () => void
		}
		onMute: () => void
		/** Undefined for a Source without Shorts. */
		hideShorts: boolean | undefined
		onHideShorts: (hide: boolean) => void
	} = $props()

	let open = $state(false)
	let anchor = $state<HTMLElement | null>(null)

	// Let the menu finish closing and return focus before the popover takes it.
	async function openNotifications() {
		await tick()
		open = true
	}
</script>

<div
	{@attach (element) => void (anchor = element)}
	data-state={open ? 'open' : 'closed'}
>
	<UnsubscribeMenu
		{disabled}
		{sourceName}
		{label}
		{onUnsubscribe}
		{move}
		{onMute}
		{hideShorts}
		{onHideShorts}
		onNotifications={openNotifications}
	/>
</div>
<NotifyPopover
	bind:open
	{anchor}
	{notify}
	{email}
	{push}
	{channels}
	{disabled}
	onChange={onNotifyChange}
/>
