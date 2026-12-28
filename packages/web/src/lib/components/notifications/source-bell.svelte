<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Popover } from 'bits-ui'
	import { BellIcon } from 'phosphor-svelte'
	import { iconButtonClass } from '#lib/reader/styles.ts'
	import NotifyPopover from './notify-popover.svelte'
	import type { Channels, NotifyChange } from '#lib/notifications/rules.ts'

	/** The Source header bell: outline when Notify is off, filled when on. */
	let {
		sourceName,
		notify,
		email,
		push,
		channels,
		disabled,
		onChange,
	}: {
		sourceName: string
		notify: boolean
		email: boolean
		push: boolean
		/** The global channels. */
		channels: Channels
		disabled: boolean
		onChange: (change: NotifyChange) => void
	} = $props()
</script>

<NotifyPopover {notify} {email} {push} {channels} {disabled} {onChange}>
	{#snippet trigger()}
		<Popover.Trigger
			class="{iconButtonClass} {notify ? 'text-accent' : ''}"
			aria-label={notify
				? m.notify.bellOn(sourceName)
				: m.notify.bellOff(sourceName)}
		>
			<BellIcon
				size={24}
				weight={notify ? 'fill' : 'regular'}
				aria-hidden="true"
			/>
		</Popover.Trigger>
	{/snippet}
</NotifyPopover>
