<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { fieldClass } from '#lib/reader/styles.ts'
	import { timezoneOptions } from '#lib/notifications/rules.ts'
	import SettingsRow from '#lib/components/settings-row.svelte'

	let {
		timezone,
		disabled,
		onChange,
	}: {
		timezone: string | null
		disabled: boolean
		onChange: (timezone: string) => void
	} = $props()
	let zones = $derived(timezoneOptions(timezone))
</script>

<SettingsRow
	id="timezone"
	controlId="timezone"
	title={m.notify.timezone}
	description={m.notify.timezoneDescription}
>
	<select
		id="timezone"
		class="{fieldClass} sm:w-72"
		value={timezone ?? 'UTC'}
		{disabled}
		aria-describedby="timezone-description"
		onchange={(event) => onChange(event.currentTarget.value)}
	>
		{#each zones as zone (zone)}<option value={zone}>{zone}</option>{/each}
	</select>
</SettingsRow>
