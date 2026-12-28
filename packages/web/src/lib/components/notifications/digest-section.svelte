<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowRightIcon } from 'phosphor-svelte'
	import type { DigestFrequency, DigestSettings } from '#lib/api.ts'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import { fieldClass } from '#lib/reader/styles.ts'
	import type { Channels } from '#lib/notifications/rules.ts'
	import ChannelToggle from './channel-toggle.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	let {
		digest,
		channels,
		onChange,
	}: {
		digest: DigestSettings
		/** The global channels. */
		channels: Channels
		onChange: (change: Partial<DigestSettings>) => void
	} = $props()
</script>

<SettingsRow
	id="digest-enabled"
	title={m.notify.digestToggle}
	description={m.notify.digestDescription}
>
	<ToggleSwitch
		checked={digest.enabled}
		label={m.notify.digestToggle}
		hideLabel
		onChange={(enabled) => onChange({ enabled })}
	/>
</SettingsRow>
{#if digest.enabled}
	<SettingsRow
		id="digest-frequency"
		controlId="digest-frequency"
		title={m.notify.frequency}
	>
		<select
			id="digest-frequency"
			class="{fieldClass} sm:w-52"
			value={digest.frequency}
			onchange={(event) =>
				onChange({ frequency: event.currentTarget.value as DigestFrequency })}
		>
			<option value="daily">{m.notify.daily}</option>
			<option value="weekly">{m.notify.weekly}</option>
		</select>
	</SettingsRow>
	{#if digest.frequency === 'weekly'}
		<SettingsRow
			id="digest-weekday"
			controlId="digest-weekday"
			title={m.notify.weekday}
		>
			<select
				id="digest-weekday"
				class="{fieldClass} sm:w-52"
				value={String(digest.weekday)}
				onchange={(event) =>
					onChange({ weekday: Number(event.currentTarget.value) })}
			>
				{#each m.notify.weekdays as name, index (index)}
					<option value={String(index + 1)}>{name}</option>
				{/each}
			</select>
		</SettingsRow>
	{/if}
	<SettingsRow id="digest-time" controlId="digest-time" title={m.notify.time}>
		<input
			id="digest-time"
			type="time"
			class="{fieldClass} sm:w-52"
			value={digest.time}
			onchange={(event) => {
				const time = event.currentTarget.value
				if (time) onChange({ time })
			}}
		/>
	</SettingsRow>
	<SettingsRow id="digest-channels" title={m.notify.deliverTo}>
		<fieldset class="grid gap-1 sm:min-w-56">
			<legend class="sr-only">{m.notify.deliverTo}</legend>
			<ToggleSwitch checked label={m.notify.inAppAlways} disabled />
			{#if channels.push !== null}
				<ChannelToggle
					channel="push"
					checked={digest.push}
					label={m.notify.pushOption}
					accessibleLabel={m.notify.digestPush}
					masked={!channels.push}
					channelsHref="#channels"
					onChange={(push) => onChange({ push })}
				/>
			{/if}
			<ChannelToggle
				channel="email"
				checked={digest.email}
				label={m.notify.emailOption}
				accessibleLabel={m.notify.digestEmail}
				masked={!channels.email}
				channelsHref="#channels"
				onChange={(email) => onChange({ email })}
			/>
		</fieldset>
	</SettingsRow>
{/if}
<div class="p-5">
	<a
		href="/digests"
		class="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-ink underline underline-offset-4"
	>
		{m.notify.digestHistory}
		<ArrowRightIcon size={16} aria-hidden="true" />
	</a>
</div>
