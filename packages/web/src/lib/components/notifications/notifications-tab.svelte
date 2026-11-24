<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { NotificationSettingsViewState } from '#lib/notifications/state.ts'
	import { notifyCount, searchSubscriptions } from '#lib/notifications/rules.ts'
	import type { DigestSettings } from '#lib/api.ts'
	import { quietButtonClass, dangerButtonClass } from '#lib/reader/styles.ts'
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
		onEmailChannel: (email: boolean) => void
		onDigest: (change: Partial<DigestSettings>) => void
		onNotify: (
			rssLink: string,
			change: { notify?: boolean; email?: boolean },
		) => void
		onQuery: (query: string) => void
		onTurnOffAllOpen: (open: boolean) => void
		onTurnOffAllConfirm: () => void
		onRetry: () => void
		onSave: () => void
		onDiscard: () => void
	} = $props()

	const listClass =
		'divide-y divide-line/70 rounded-2xl border border-line/70 bg-reader'
	const headingClass = 'mb-3 text-base font-bold text-ink'

	let settings = $derived(view.settings)
	let visible = $derived(searchSubscriptions(view.subscriptions, view.query))
</script>

{#if view.status === 'loading'}
	<p class="mt-6 text-base text-muted" role="status">{m.notify.loading}</p>
{:else if view.status === 'error' || !settings}
	<div class="mt-6">
		<p class="text-base text-accent" role="alert">
			{view.message || m.notify.loadFailed}
		</p>
		<button type="button" class="{quietButtonClass} mt-3" onclick={onRetry}>
			{m.retry}
		</button>
	</div>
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
					email={settings.channels.email}
					disabled={false}
					onEmailChange={onEmailChannel}
				/>
			</div>
		</section>
		<section aria-labelledby="digest-heading">
			<h2 id="digest-heading" class={headingClass}>{m.notify.digest}</h2>
			<div class={listClass}>
				<DigestSection
					digest={settings.digest}
					emailEnabled={settings.channels.email}
					disabled={false}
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
			{#if !settings.channels.email && view.subscriptions.length > 0}
				<p class="mb-3 text-sm text-muted">
					{m.notify.emailOff}
					<a
						class="font-semibold text-ink underline underline-offset-4"
						href="#channels"
					>
						{m.notify.turnOnInChannels}
					</a>
				</p>
			{/if}
			<div class={listClass}>
				<SubscriptionNotifyList
					subscriptions={visible}
					total={view.subscriptions.length}
					query={view.query}
					emailEnabled={settings.channels.email}
					{onQuery}
					onChange={onNotify}
				/>
			</div>
			<div class="mt-4 {listClass}">
				<TurnOffAllRow
					notifyCount={notifyCount(view.saved?.subscriptions ?? [])}
					disabled={false}
					onTurnOffAll={() => onTurnOffAllOpen(true)}
				/>
			</div>
		</section>
	</div>
	<SettingsSaveBar
		dirty={view.dirty.notifications}
		status={view.saveStatus.notifications}
		message={view.saveMessage.notifications}
		{onSave}
		{onDiscard}
	/>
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
