<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Popover } from 'bits-ui'
	import { BellIcon } from 'phosphor-svelte'
	import { iconButtonClass } from '#lib/reader/styles.ts'
	import NotifyPopover from './notify-popover.svelte'

	/** The Source header bell: outline when Notify is off, filled when on. */
	let {
		sourceName,
		notify,
		email,
		emailEnabled,
		disabled,
		onChange,
	}: {
		sourceName: string
		notify: boolean
		email: boolean
		emailEnabled: boolean
		disabled: boolean
		onChange: (change: { notify?: boolean; email?: boolean }) => void
	} = $props()
</script>

<NotifyPopover {notify} {email} {emailEnabled} {disabled} {onChange}>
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
