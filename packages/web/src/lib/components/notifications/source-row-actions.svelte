<script lang="ts">
	import { tick } from 'svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import NotifyPopover from './notify-popover.svelte'

	/** A Source row's menu: Notifications (opens the Notify popover) and Unsubscribe. */
	let {
		label,
		sourceName,
		notify,
		email,
		emailEnabled,
		disabled,
		onNotifyChange,
		onUnsubscribe,
	}: {
		label: string
		sourceName: string
		notify: boolean
		email: boolean
		emailEnabled: boolean
		disabled: boolean
		onNotifyChange: (change: { notify?: boolean; email?: boolean }) => void
		onUnsubscribe: () => void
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
		onNotifications={openNotifications}
	/>
</div>
<NotifyPopover
	bind:open
	{anchor}
	{notify}
	{email}
	{emailEnabled}
	{disabled}
	onChange={onNotifyChange}
/>
