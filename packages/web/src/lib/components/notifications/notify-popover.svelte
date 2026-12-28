<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Popover } from 'bits-ui'
	import type { Snippet } from 'svelte'
	import { menuClass } from '#lib/reader/styles.ts'
	import NotifyPanel from './notify-panel.svelte'
	import type { Channels, NotifyChange } from '#lib/notifications/rules.ts'

	/** The Notify popover for a Subscription, opened from a bell or a row menu. */
	let {
		open = $bindable(false),
		notify,
		email,
		push,
		channels,
		disabled,
		onChange,
		trigger,
		anchor,
		align = 'end',
	}: {
		open?: boolean
		notify: boolean
		email: boolean
		push: boolean
		/** The global channels. */
		channels: Channels
		disabled: boolean
		onChange: (change: NotifyChange) => void
		/** The control that opens the popover (omit when opened from a menu). */
		trigger?: Snippet
		/** Element to position against when there is no trigger. */
		anchor?: HTMLElement | null
		align?: 'start' | 'end'
	} = $props()
</script>

<Popover.Root bind:open>
	{#if trigger}{@render trigger()}{/if}
	<Popover.Portal>
		<Popover.Content
			class="{menuClass} w-72 p-4"
			{align}
			sideOffset={6}
			customAnchor={anchor ?? null}
			role="dialog"
			aria-label={m.notify.popoverTitle}
		>
			<h3 class="mb-2 text-sm font-bold text-ink">{m.notify.popoverTitle}</h3>
			<NotifyPanel
				{notify}
				{email}
				{push}
				{channels}
				{disabled}
				onNotifyChange={(next) => onChange({ notify: next })}
				onEmailChange={(next) => onChange({ email: next })}
				onPushChange={(next) => onChange({ push: next })}
			/>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
