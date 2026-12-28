<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { Channel } from '#lib/notifications/rules.ts'

	/** Why a channel's choices are disabled (the channel is off), with a link to turn it on. */
	let {
		channel,
		href = '/settings?tab=notifications#channels',
	}: {
		channel: Channel
		/** The channels; on the Settings page, their own anchor. */
		href?: string
	} = $props()
</script>

<span class="text-sm text-muted">
	{channel === 'email' ? m.notify.emailOff : m.notify.pushOff}
	<a class="font-semibold text-ink underline underline-offset-4" {href}>
		{channel === 'email' ? m.notify.turnOnInChannels : m.notify.turnOnPush}
	</a>
</span>
