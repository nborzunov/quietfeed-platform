<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'

	/** Why Email choices are disabled (global Email is off), with a link to turn it back on. */
	let {
		href = '/settings?tab=notifications#channels',
		class: className = '',
	}: {
		/** The Email setting; on the Settings page, its own anchor. */
		href?: string
		class?: string
	} = $props()
</script>

<span class={['text-sm text-muted', className]}>
	{m.notify.emailOff}
	<a class="font-semibold text-ink underline underline-offset-4" {href}>
		{m.notify.turnOnInChannels}
	</a>
</span>
