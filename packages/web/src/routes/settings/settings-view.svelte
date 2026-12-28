<script lang="ts">
	import LegalLinks from '#lib/components/legal-links.svelte'
	import { Dialog, Tabs } from 'bits-ui'
	import { messages as m, languages } from '#lib/i18n/en.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'
	import { reading } from '#lib/reader/reading.svelte.ts'
	import ReadingSettings from '#lib/components/reading-settings.svelte'
	import {
		fieldClass,
		iconButtonClass,
		quietButtonClass,
		dangerButtonClass,
		primaryButtonClass,
		settingsListClass as listClass,
	} from '#lib/reader/styles.ts'
	import {
		afterNavigate,
		beforeNavigate,
		goto,
		invalidateAll,
	} from '$app/navigation'
	import { onDestroy, onMount, untrack } from 'svelte'
	import { page } from '$app/state'
	import { createAccountState, confirmsEmail } from '#lib/account/state.ts'
	import { saveFile } from '#lib/account/save-file.ts'
	import ImportDialog from '#lib/components/import-dialog.svelte'
	import { subscriptionImport } from '#lib/imports/state.ts'
	import DeleteAccountDialog from '#lib/components/delete-account-dialog.svelte'
	import { createNotificationSettingsState } from '#lib/notifications/state.ts'
	import { createPushState } from '#lib/push/state.ts'
	import { forgetPush } from '#lib/push/account.ts'
	import type { PushActions } from '#lib/components/notifications/push-actions.ts'
	import NotificationsTab from '#lib/components/notifications/notifications-tab.svelte'
	import TimezoneSelect from '#lib/components/notifications/timezone-select.svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'
	import SettingsSaveBar from '#lib/components/settings-save-bar.svelte'
	import MutingTab from '#lib/components/muting/muting-tab.svelte'
	import { muting } from '#lib/muting/state.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import ShortcutsTab from '#lib/components/shortcuts-tab.svelte'
	import { hiddenActions, shortcutSettingsGroups } from '#lib/shortcuts/list.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { shortcuts } from '#lib/shortcuts/state.ts'
	import {
		isForcedNavigation,
		navigateForced,
	} from '#lib/auth/forced-navigation.ts'
	import type { Account } from '#lib/api.ts'
	import {
		ArrowLeftIcon,
		DownloadSimpleIcon,
		FileArrowUpIcon,
		TrashIcon,
	} from 'phosphor-svelte'

	const groupClass = `mt-6 ${listClass}`
	const tabClass =
		'settings-tab shrink-0 rounded-xl px-3 py-3 font-semibold text-muted'

	/**
	 * Settings for one account. The page keys this view on the account, so a
	 * different account (after an outage, or another tab signing in) gets a
	 * fresh view: its own email, a fresh load and no drafts from the last one.
	 */
	let { account: signedIn }: { account: Account | null } = $props()

	const email = untrack(() => signedIn?.email ?? '')
	const account = createAccountState({
		email,
		save: saveFile,
		onDeleted: () => {
			void forgetPush()
			return navigateForced(() =>
				goto('/sign-in', { refreshAll: true, replace: true }),
			)
		},
	})
	onDestroy(account.dispose)

	const notifications = createNotificationSettingsState({
		// The search page's copy follows the setting, which the account carries.
		onSearchSaved: () => void invalidateAll(),
	})
	onDestroy(notifications.dispose)
	const push = createPushState(untrack(() => signedIn?.id ?? ''))
	onDestroy(push.dispose)
	const pushActions: PushActions = {
		async onChannel(on) {
			if (!on || (await push.turnOnChannel())) notifications.setPushChannel(on)
		},
		onThisBrowser: (on) => void (on ? push.turnOn() : push.turnOff()),
		onAskRemove: push.askRemove,
		onCancelRemove: push.cancelRemove,
		onConfirmRemove: () => void push.confirmRemove(),
		onRetry: () => void push.load(),
	}
	onMount(() => {
		if (!untrack(() => signedIn)) return
		void notifications.load()
		void push.load()
		void muting.load()
	})
	const tabs = [
		'general',
		'notifications',
		'muting',
		'appearance',
		'shortcuts',
		'data',
		'account',
	]
	/** Shortcuts needs a keyboard-and-mouse device; touch-only devices never see the tab. */
	const available = (tab: string) =>
		tabs.includes(tab) &&
		(signedIn || tab === 'appearance') &&
		(tab !== 'shortcuts' || $finePointer)
	const tabFromUrl = () => {
		const tab = page.url.searchParams.get('tab') ?? ''
		return available(tab) ? tab : 'general'
	}
	// Drafts live in the state module, so switching tabs keeps them: only
	// leaving the Settings page asks about unsaved changes.
	let tab = $state(untrack(tabFromUrl))
	// A link to another tab (the shortcut list's "Settings → Shortcuts") while Settings is open.
	afterNavigate(({ type }) => {
		if (type !== 'enter') tab = tabFromUrl()
	})
	onDestroy(shortcuts.cancelRecording)
	// An import goes on without its dialog, and ends in a toast.
	onDestroy(subscriptionImport.discard)

	beforeNavigate((navigation) => {
		if (
			navigation.type !== 'leave' &&
			!isForcedNavigation() &&
			subscriptionImport.askBeforeLeaving()
		)
			return navigation.cancel()
		if (!notifications.hasUnsaved()) return
		// The session ended or the account was deleted: nothing left to save to.
		if (isForcedNavigation()) return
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
		const delta = navigation.type === 'popstate' ? navigation.delta : undefined
		notifications.requestLeave(() => {
			// Back/Forward: move through history by the same steps instead of
			// pushing a new entry, so the browser buttons keep working.
			if (delta) history.go(delta)
			else if (to.origin === location.origin) void goto(to)
			else location.assign(to)
		})
	})
</script>

<main id="reader" class="mx-auto max-w-2xl px-6 py-6 sm:py-10">
	<header class="flex items-center gap-3">
		<a href="/" class={iconButtonClass} aria-label={m.backToSubscriptions}>
			<ArrowLeftIcon size={22} aria-hidden="true" />
		</a>
		<h1 class="text-xl font-bold">{m.settings}</h1>
	</header>
	<Tabs.Root bind:value={tab} class="mt-8">
		<Tabs.List
			aria-label={m.settings}
			class="flex flex-wrap gap-1 border-b border-line pb-3"
		>
			<Tabs.Trigger value="general" class={tabClass}>
				{m.general}
			</Tabs.Trigger>
			{#if signedIn}
				<Tabs.Trigger value="notifications" class={tabClass}>
					{m.notify.tab}
				</Tabs.Trigger>
				<Tabs.Trigger value="muting" class={tabClass}>
					{m.muting.tab}
				</Tabs.Trigger>
			{/if}
			<Tabs.Trigger value="appearance" class={tabClass}>
				{m.appearance}
			</Tabs.Trigger>
			{#if signedIn && $finePointer}
				<Tabs.Trigger value="shortcuts" class={tabClass}>
					{m.shortcuts.tab}
				</Tabs.Trigger>
			{/if}
			{#if signedIn}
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
				{#if signedIn && $notifications.settings}
					<TimezoneSelect
						timezone={$notifications.settings.timezone}
						onChange={notifications.setTimezone}
					/>
					{#if signedIn.searchEnabled}
						<SettingsRow
							id="search-text"
							title={m.search.setting}
							description={m.search.settingDescription}
						>
							<ToggleSwitch
								checked={$notifications.settings.search.text}
								label={m.search.setting}
								hideLabel
								onChange={notifications.setSearchText}
							/>
						</SettingsRow>
					{/if}
				{/if}
			</div>
			{#if signedIn && $notifications.settings}
				<SettingsSaveBar
					save={$notifications.save.general}
					onSave={() => notifications.save('general')}
					onDiscard={() => notifications.discard('general')}
				/>
			{/if}
		</Tabs.Content>
		{#if signedIn}
			<Tabs.Content value="notifications" class="mt-0">
				<NotificationsTab
					view={$notifications}
					push={$push}
					{pushActions}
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
		{#if signedIn}
			<Tabs.Content value="muting" class="mt-6">
				<MutingTab
					view={$muting}
					onRetry={() => void muting.load()}
					onNew={() => muting.startRule()}
					onEdit={muting.editRule}
					onDelete={muting.requestDelete}
					onCancelDelete={muting.cancelDelete}
					onConfirmDelete={() => void muting.confirmDelete()}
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
			<ReadingSettings
				font={reading.font}
				size={reading.size}
				onFont={(font) => reading.chooseFont(font)}
				onSize={(size) => reading.chooseSize(size)}
			/>
		</Tabs.Content>
		{#if signedIn && $finePointer}
			<Tabs.Content value="shortcuts">
				<ShortcutsTab
					view={$shortcuts}
					groups={shortcutSettingsGroups(
						$shortcuts.bindings,
						$shortcuts.custom,
						hiddenActions(signedIn),
					)}
					onStartRecording={shortcuts.startRecording}
					onCancelRecording={shortcuts.cancelRecording}
					onRecordKey={shortcuts.recordKey}
					onReset={(action) => void shortcuts.reset(action)}
					onResetAllOpen={shortcuts.setResetAllOpen}
					onResetAllConfirm={() => void shortcuts.confirmResetAll()}
				/>
			</Tabs.Content>
		{/if}
		{#if signedIn}
			<Tabs.Content value="data" class="mt-6">
				<div class={listClass}>
					<SettingsRow
						id="import-subscriptions"
						title={m.imports.title}
						description={m.imports.description}
					>
						<button
							type="button"
							class="{quietButtonClass} w-full sm:w-auto"
							aria-describedby="import-subscriptions-description"
							onclick={() => void subscriptionImport.openDialog()}
						>
							<FileArrowUpIcon size={18} aria-hidden="true" />
							<span>{m.imports.action}</span>
						</button>
					</SettingsRow>
					<SettingsRow
						id="export-subscriptions"
						title={m.exportSubscriptions}
						description={m.exportSubscriptionsDescription}
					>
						{#snippet note()}
							{#if $account.exportedAsLinks.length > 0}
								<p role="status" class="leading-relaxed text-ink wrap-anywhere">
									{m.exportedAsLinks($account.exportedAsLinks)}
								</p>
							{/if}
						{/snippet}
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
			<ImportDialog
				view={$subscriptionImport}
				onRequestClose={subscriptionImport.requestClose}
				onPick={(file) => void subscriptionImport.pick(file)}
				onConfirm={() => void subscriptionImport.confirm()}
				onRetry={() => void subscriptionImport.retry()}
				onShowReport={subscriptionImport.showReport}
				onAnother={subscriptionImport.importAnother}
				onKeepEditing={subscriptionImport.keepEditing}
				onDiscard={subscriptionImport.discard}
			/>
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
	<LegalLinks />
</main>

<style>
	main :global(.settings-tab[data-state='active']) {
		background-color: var(--color-reader);
		color: var(--color-ink);
	}
</style>
