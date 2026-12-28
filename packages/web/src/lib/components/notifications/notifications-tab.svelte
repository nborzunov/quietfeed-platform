<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import LoadError from '#lib/components/load-error.svelte'
	import type { NotificationSettingsViewState } from '#lib/notifications/state.ts'
	import { searchSubscriptions } from '#lib/notifications/rules.ts'
	import type { DigestSettings } from '#lib/api.ts'
	import {
		quietButtonClass,
		dangerButtonClass,
		settingsListClass as listClass,
	} from '#lib/reader/styles.ts'
	import type { NotifyChange } from '#lib/notifications/rules.ts'
	import type { PushViewState } from '#lib/push/state.ts'
	import ChannelMaskNote from './channel-mask-note.svelte'
	import type { PushActions } from './push-actions.ts'
	import { Dialog } from 'bits-ui'
	import { TrashIcon } from 'phosphor-svelte'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import ChannelsSection from './channels-section.svelte'
	import DigestSection from './digest-section.svelte'
	import SubscriptionNotifyList from './subscription-notify-list.svelte'
	import TurnOffAllRow from './turn-off-all-row.svelte'
	import SettingsSaveBar from '#lib/components/settings-save-bar.svelte'

	let {
		view,
		push,
		pushActions,
		onEmailChannel,
		onDigest,
		onNotify,
		onQuery,
		onTurnOffAllOpen,
		onTurnOffAllConfirm,
		onRetry,
		onSave,
		onDiscard,
	}: {
		view: NotificationSettingsViewState
		push: PushViewState
		pushActions: PushActions
		onEmailChannel: (email: boolean) => void
		onDigest: (change: Partial<DigestSettings>) => void
		onNotify: (rssLink: string, change: NotifyChange) => void
		onQuery: (query: string) => void
		onTurnOffAllOpen: (open: boolean) => void
		onTurnOffAllConfirm: () => void
		onRetry: () => void
		onSave: () => void
		onDiscard: () => void
	} = $props()

	const headingClass = 'mb-3 text-base font-bold text-ink'

	let settings = $derived(view.settings)
	let visible = $derived(searchSubscriptions(view.subscriptions, view.query))
</script>

{#if view.status === 'loading'}
	<p class="mt-6 text-base text-muted" role="status">{m.notify.loading}</p>
{:else if view.status === 'error' || !settings}
	<LoadError
		class="mt-6"
		message={view.message || m.notify.loadFailed}
		{onRetry}
	/>
{:else}
	{#if view.message}
		<p role="alert" class="mt-6 text-sm font-semibold text-accent">
			{view.message}
		</p>
	{/if}
	<div class="mt-6 grid gap-8">
		<section
			id="channels"
			aria-labelledby="channels-heading"
			class="scroll-mt-6"
		>
			<h2 id="channels-heading" class={headingClass}>{m.notify.channels}</h2>
			<div class={listClass}>
				<ChannelsSection
					channels={settings.channels}
					{push}
					{pushActions}
					onEmailChange={onEmailChannel}
				/>
			</div>
		</section>
		<section aria-labelledby="digest-heading">
			<h2 id="digest-heading" class={headingClass}>{m.notify.digest}</h2>
			<div class={listClass}>
				<DigestSection
					digest={settings.digest}
					channels={settings.channels}
					onChange={onDigest}
				/>
			</div>
		</section>
		<section aria-labelledby="subscriptions-heading">
			<h2 id="subscriptions-heading" class={headingClass}>
				{m.notify.subscriptions}
			</h2>
			<p class="-mt-2 mb-3 text-sm leading-relaxed text-muted">
				{m.notify.subscriptionsDescription}
			</p>
			{#if view.subscriptions.length > 0}
				{#each ['push', 'email'] as const as channel (channel)}
					{#if settings.channels[channel] === false}
						<p class="mb-3"><ChannelMaskNote {channel} href="#channels" /></p>
					{/if}
				{/each}
			{/if}
			<div class={listClass}>
				<SubscriptionNotifyList
					subscriptions={visible}
					total={view.subscriptions.length}
					query={view.query}
					channels={settings.channels}
					{onQuery}
					onChange={onNotify}
				/>
			</div>
			<div class="mt-4 {listClass}">
				<TurnOffAllRow
					notifyCount={view.disableAllCount}
					blocked={view.disableAllBlocked}
					onTurnOffAll={() => onTurnOffAllOpen(true)}
				/>
			</div>
		</section>
	</div>
	<SettingsSaveBar save={view.save.notifications} {onSave} {onDiscard} />
	<ConfirmDialog
		open={view.disableAllOpen}
		onOpenChange={onTurnOffAllOpen}
		title={m.notify.turnOffAllTitle(view.disableAllCount)}
		description={m.notify.turnOffAllConfirmDescription}
		onSubmit={onTurnOffAllConfirm}
	>
		<div class="mt-7 flex flex-wrap justify-end gap-2.5">
			<Dialog.Close type="button" class={quietButtonClass}>
				{m.notify.keepNotifications}
			</Dialog.Close>
			<button
				type="submit"
				class={dangerButtonClass}
				disabled={view.disablingAll}
			>
				<span>
					{view.disablingAll ? m.notify.turningOff : m.notify.turnOffAllButton}
				</span>
				<TrashIcon size={17} weight="regular" aria-hidden="true" />
			</button>
		</div>
	</ConfirmDialog>
{/if}
