<script lang="ts">
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import { Tabs } from 'bits-ui'
	import { messages as m, languages } from '#lib/i18n/en.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'
	import {
		fieldClass,
		iconButtonClass,
		quietButtonClass,
		dangerButtonClass,
		primaryButtonClass,
	} from '#lib/reader/styles.ts'
	import { Dialog } from 'bits-ui'
	import { beforeNavigate, goto } from '$app/navigation'
	import { onDestroy, onMount, untrack } from 'svelte'
	import { page } from '$app/state'
	import { createAccountState, confirmsEmail } from '#lib/account/state.ts'
	import { saveFile } from '#lib/account/save-file.ts'
	import DeleteAccountDialog from '#lib/components/delete-account-dialog.svelte'
	import { createNotificationSettingsState } from '#lib/notifications/state.ts'
	import NotificationsTab from '#lib/components/notifications/notifications-tab.svelte'
	import TimezoneSelect from '#lib/components/notifications/timezone-select.svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import SettingsSaveBar from '#lib/components/settings-save-bar.svelte'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { DownloadSimpleIcon, TrashIcon } from 'phosphor-svelte'
	import type { PageProps } from './$types'

	const listClass =
		'divide-y divide-line/70 rounded-2xl border border-line/70 bg-reader'
	const groupClass = `mt-6 ${listClass}`
	const tabClass =
		'settings-tab shrink-0 rounded-xl px-3 py-3 font-semibold text-muted sm:px-4'

	let { data }: PageProps = $props()

	// The account is fixed for this page's lifetime; deletion navigates away.
	const email = untrack(() => data.account?.email ?? '')
	const account = createAccountState({
		email,
		save: saveFile,
		onDeleted: () => goto('/sign-in', { refreshAll: true, replace: true }),
	})
	onDestroy(account.dispose)

	const notifications = createNotificationSettingsState()
	onDestroy(notifications.dispose)
	onMount(() => {
		if (data.account) void notifications.load()
	})
	const tabs = ['general', 'notifications', 'appearance', 'data', 'account']
	const initialTab = untrack(() => {
		const tab = page.url.searchParams.get('tab') ?? ''
		return tabs.includes(tab) && (data.account || tab === 'appearance')
			? tab
			: 'general'
	})
	let tab = $state(initialTab)

	/** Tabs with a Save: leaving one with unsaved changes asks first. */
	const saveScope = (value: string) =>
		value === 'general' || value === 'notifications' ? value : undefined

	function selectTab(next: string) {
		if (next === tab) return
		const scope = saveScope(tab)
		if (scope) notifications.requestLeave(() => (tab = next), scope)
		else tab = next
	}

	beforeNavigate((navigation) => {
		if (!notifications.hasUnsaved()) return
		const to = navigation.to?.url
		// In-page anchors (such as the link to the Email setting) stay on the page.
		if (
			to &&
			to.pathname === page.url.pathname &&
			to.search === page.url.search
		)
			return
		// Closing or reloading the tab: the browser shows its own prompt.
		navigation.cancel()
		if (navigation.type === 'leave' || !to) return
		notifications.requestLeave(() => {
			if (to.origin === location.origin) void goto(to)
			else location.assign(to)
		})
	})
</script>

<svelte:head><title>{m.settings} {m.pageTitleSuffix}</title></svelte:head>
<main id="reader" class="mx-auto max-w-2xl px-6 py-6 sm:py-10">
	<header class="flex items-center gap-3">
		<a href="/" class={iconButtonClass} aria-label={m.backToSubscriptions}>
			<ArrowLeftIcon size={22} aria-hidden="true" />
		</a>
		<h1 class="text-xl font-bold">{m.settings}</h1>
	</header>
	<!-- Manual activation: closing the unsaved-changes dialog returns focus to a tab without switching to it. -->
	<Tabs.Root
		bind:value={() => tab, selectTab}
		activationMode="manual"
		class="mt-8"
	>
		<Tabs.List
			aria-label={m.settings}
			class="flex gap-1 overflow-x-auto border-b border-line pb-3 sm:gap-2"
		>
			<Tabs.Trigger value="general" class={tabClass}>
				{m.general}
			</Tabs.Trigger>
			{#if data.account}
				<Tabs.Trigger value="notifications" class={tabClass}>
					{m.notify.tab}
				</Tabs.Trigger>
			{/if}
			<Tabs.Trigger value="appearance" class={tabClass}>
				{m.appearance}
			</Tabs.Trigger>
			{#if data.account}
				<Tabs.Trigger value="data" class={tabClass}>
					{m.data}
				</Tabs.Trigger>
				<Tabs.Trigger value="account" class={tabClass}>
					{m.account}
				</Tabs.Trigger>
			{/if}
		</Tabs.List>
		<Tabs.Content value="general" class="mt-6">
			<div class={listClass}>
				<SettingsRow id="language" controlId="language" title={m.language}>
					<select id="language" class="{fieldClass} sm:w-52" value="en">
						{#each languages as language (language.code)}<option
								value={language.code}
							>
								{language.label}
							</option>{/each}
					</select>
				</SettingsRow>
				{#if data.account && $notifications.settings}
					<TimezoneSelect
						timezone={$notifications.settings.timezone}
						disabled={false}
						onChange={notifications.setTimezone}
					/>
				{/if}
			</div>
			{#if data.account && $notifications.settings}
				<SettingsSaveBar
					dirty={$notifications.dirty.general}
					status={$notifications.saveStatus.general}
					message={$notifications.saveMessage.general}
					onSave={() => notifications.save('general')}
					onDiscard={() => notifications.discard('general')}
				/>
			{/if}
		</Tabs.Content>
		{#if data.account}
			<Tabs.Content value="notifications" class="mt-0">
				<NotificationsTab
					view={$notifications}
					onEmailChannel={notifications.setEmailChannel}
					onDigest={notifications.setDigest}
					onNotify={notifications.setNotify}
					onQuery={notifications.setQuery}
					onTurnOffAllOpen={notifications.setDisableAllOpen}
					onTurnOffAllConfirm={notifications.confirmDisableAll}
					onRetry={notifications.load}
					onSave={() => notifications.save('notifications')}
					onDiscard={() => notifications.discard('notifications')}
				/>
			</Tabs.Content>
		{/if}
		<Tabs.Content value="appearance" class={groupClass}>
			<SettingsRow id="theme" controlId="theme" title={m.colorTheme}>
				<select
					id="theme"
					class="{fieldClass} sm:w-52"
					value={theme.preference}
					onchange={(event) => theme.choose(event.currentTarget.value)}
				>
					<option value="system">{m.system}</option><option value="light">
						{m.light}
					</option><option value="dark">
						{m.dark}
					</option>
				</select>
			</SettingsRow>
		</Tabs.Content>
		{#if data.account}
			<Tabs.Content value="data" class="mt-6">
				<div class={listClass}>
					<SettingsRow
						id="export-subscriptions"
						title={m.exportSubscriptions}
						description={m.exportSubscriptionsDescription}
					>
						<button
							type="button"
							class="{quietButtonClass} w-full sm:w-auto"
							aria-describedby="export-subscriptions-description"
							disabled={$account.downloading !== undefined}
							onclick={() => account.download('subscriptions')}
						>
							<DownloadSimpleIcon size={18} aria-hidden="true" />
							<span>
								{$account.downloading === 'subscriptions'
									? m.downloading
									: m.downloadOpml}
							</span>
						</button>
					</SettingsRow>
					<SettingsRow
						id="export-all"
						title={m.exportAllData}
						description={m.exportAllDataDescription}
					>
						<button
							type="button"
							class="{quietButtonClass} w-full sm:w-auto"
							aria-describedby="export-all-description"
							disabled={$account.downloading !== undefined}
							onclick={() => account.download('all')}
						>
							<DownloadSimpleIcon size={18} aria-hidden="true" />
							<span>
								{$account.downloading === 'all'
									? m.downloading
									: m.downloadJson}
							</span>
						</button>
					</SettingsRow>
				</div>
				{#if $account.exportMessage}
					<p role="alert" class="mt-3 text-sm font-semibold text-accent">
						{$account.exportMessage}
					</p>
				{/if}
			</Tabs.Content>
			<Tabs.Content value="account" class="mt-6 grid gap-6">
				<div class={listClass}>
					<SettingsRow id="account-email" title={m.email}>
						<p class="break-all text-ink">{email}</p>
					</SettingsRow>
				</div>
				<div class={listClass}>
					<SettingsRow
						id="delete-account"
						title={m.deleteAccount}
						description={m.deleteAccountRowDescription}
					>
						<button
							type="button"
							class="{dangerButtonClass} w-full sm:w-auto"
							aria-describedby="delete-account-description"
							onclick={() => account.setDeleteOpen(true)}
						>
							<TrashIcon size={18} aria-hidden="true" />
							<span>{m.deleteAccount}</span>
						</button>
					</SettingsRow>
				</div>
			</Tabs.Content>
			<DeleteAccountDialog
				open={$account.deleteOpen}
				{email}
				confirmation={$account.confirmation}
				confirmed={confirmsEmail($account.confirmation, email)}
				deleting={$account.deleting}
				message={$account.deleteMessage}
				onOpenChange={account.setDeleteOpen}
				onConfirmationChange={account.setConfirmation}
				onConfirm={account.confirmDelete}
			/>
		{/if}
	</Tabs.Root>
	<ConfirmDialog
		open={$notifications.leaveOpen}
		onOpenChange={(open) => {
			if (!open) notifications.cancelLeave()
		}}
		title={m.saveBar.leaveTitle}
		description={m.saveBar.leaveDescription}
		onSubmit={notifications.confirmLeave}
	>
		<div class="mt-7 flex flex-wrap justify-end gap-2.5">
			<Dialog.Close type="button" class={quietButtonClass}>
				{m.saveBar.keepEditing}
			</Dialog.Close>
			<button type="submit" class={primaryButtonClass}>
				{m.saveBar.discardChanges}
			</button>
		</div>
	</ConfirmDialog>
</main>

<style>
	main :global(.settings-tab[data-state='active']) {
		background-color: var(--color-reader);
		color: var(--color-ink);
	}
</style>
