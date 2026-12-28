<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { TrashIcon } from 'phosphor-svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'
	import { deviceName } from '#lib/push/device-name.ts'
	import { dangerButtonClass } from '#lib/reader/styles.ts'
	import { formatWhen } from '#lib/reader/text.ts'
	import type { PushViewState } from '#lib/push/state.ts'
	import type { PushActions } from './push-actions.ts'
	import RemoveBrowserDialog from './remove-browser-dialog.svelte'

	/** The Push channel, this browser, and the other browsers it reaches. */
	let {
		enabled,
		view,
		actions,
	}: {
		/** The account's Push channel. */
		enabled: boolean
		view: PushViewState
		actions: PushActions
	} = $props()

	/** Neither this browser nor another could get anything. */
	let unavailable = $derived(
		!enabled &&
			view.others.length === 0 &&
			(view.problem === 'unsupported' || view.problem === 'install'),
	)
</script>

{#snippet problem()}
	{#if view.problem === 'blocked'}
		<p class="mt-2 font-semibold text-ink">{m.push.blocked}</p>
		<p class="mt-1 leading-relaxed text-muted">{m.push.blockedSteps}</p>
	{:else if view.problem}
		<p class="mt-2 leading-relaxed text-ink">{m.push[view.problem]}</p>
	{/if}
{/snippet}

<SettingsRow
	id="push-channel"
	title={m.push.channel}
	description={m.push.channelDescription}
>
	{#snippet note()}
		<div role="status">
			{#if view.busy}
				<p class="mt-2 text-muted">{m.push.turningOn}</p>
			{:else}
				{@render problem()}
			{/if}
		</div>
	{/snippet}
	<ToggleSwitch
		checked={enabled}
		label={m.push.channel}
		hideLabel
		disabled={view.busy || view.status !== 'ready' || unavailable}
		onChange={actions.onChannel}
	/>
</SettingsRow>
{#if view.status === 'error'}
	<LoadError
		class="p-5"
		message={m.push.loadFailed}
		onRetry={actions.onRetry}
	/>
{:else if view.status === 'ready'}
	{#if enabled || view.here}
		<SettingsRow
			id="push-this-browser"
			level={3}
			title={m.push.thisBrowser}
			description={m.push.thisBrowserDescription}
		>
			<ToggleSwitch
				checked={view.here !== null}
				label={m.push.thisBrowser}
				hideLabel
				disabled={view.busy || (!enabled && !view.here)}
				onChange={actions.onThisBrowser}
			/>
		</SettingsRow>
	{/if}
	{#if view.others.length > 0}
		<div class="p-5">
			<h3 id="push-others" class="text-base font-semibold text-ink">
				{m.push.otherBrowsers}
			</h3>
			<ul class="mt-2 grid gap-1" aria-labelledby="push-others">
				{#each view.others as device (device.deviceId)}
					{@const name = deviceName(device)}
					<li class="flex items-center justify-between gap-4 py-1">
						<div class="min-w-0">
							<p class="truncate text-base text-ink">{name}</p>
							<p class="text-sm text-muted">
								{m.push.added(formatWhen(device.createdAt))}
							</p>
						</div>
						<button
							type="button"
							class="{dangerButtonClass} shrink-0"
							aria-label={m.push.removeFor(name)}
							onclick={() => actions.onAskRemove(device)}
						>
							<TrashIcon size={18} aria-hidden="true" />
							<span>{m.push.remove}</span>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/if}
<RemoveBrowserDialog
	device={view.removing}
	busy={view.removeBusy}
	message={view.removeMessage}
	onCancel={actions.onCancelRemove}
	onConfirm={actions.onConfirmRemove}
/>
