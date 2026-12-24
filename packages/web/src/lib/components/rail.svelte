<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import CountBadge from '#lib/components/count-badge.svelte'
	import FeedBell from '#lib/components/notifications/feed-bell.svelte'
	import Tip from '#lib/components/tip.svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import { DropdownMenu } from 'bits-ui'
	import {
		GearIcon,
		KeyboardIcon,
		QuestionIcon,
		HeartIcon,
		ClockIcon,
		BooksIcon,
		BellIcon,
		MagnifyingGlassIcon,
		PlusIcon,
		SignOutIcon,
	} from 'phosphor-svelte'
	import { HELP_HREF } from '#lib/help/href.ts'
	import { isPlainClick } from '#lib/navigation/plain-click.ts'
	import { SEARCH_PATH } from '#lib/search/place.ts'
	import { initials } from '#lib/reader/text.ts'
	import { menuClass, menuItemClass } from '#lib/reader/styles.ts'
	let {
		view,
		elsewhere = false,
		searchEnabled,
		email,
		addOpen,
		unread,
		notificationUnread,
		signingOut,
		shortcutsAvailable,
		onSearch,
		onAdd,
		onShortcuts,
		onSignOut,
	}: {
		/** The open reader view; with `elsewhere`, `search` or `''` on pages outside the reader. */
		view: string
		/** A page outside the reader (Notifications, Digests): no destination is current. */
		elsewhere?: boolean
		/** Global search is on: without it nothing here mentions search. */
		searchEnabled: boolean
		email: string
		addOpen: boolean
		unread: number
		/** Unread Notifications: the mobile More badge and its Notifications item. */
		notificationUnread: number
		signingOut: boolean
		/** A fine pointer that hovers: the device can use keyboard shortcuts. */
		shortcutsAvailable: boolean
		/** A plain click on Search: the overlay, or the page where there is no room for it. */
		onSearch: () => void
		onAdd: () => void
		/** Opens the shortcut list. */
		onShortcuts: () => void
		onSignOut: () => void
	} = $props()
	let subscriptionsCurrent = $derived(
		!elsewhere && view !== 'favorite' && view !== 'later',
	)
	const iconButton =
		'relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-muted transition-colors hover:text-ink aria-[current=page]:text-accent disabled:opacity-45 md:grid md:size-11 md:min-h-0 md:flex-none md:place-items-center md:p-0 md:hover:bg-hover'
	const navLabel = 'text-xs font-semibold leading-none md:sr-only'
</script>

{#snippet shortcutsItem()}
	{#if shortcutsAvailable}
		<DropdownMenu.Item
			class={menuItemClass}
			onSelect={onShortcuts}
			data-shortcuts-menu-item
		>
			<KeyboardIcon size={20} aria-hidden="true" /><span class="flex-1">
				{m.shortcuts.title}
			</span><KeyHint action="help.shortcuts" variant="surface" />
		</DropdownMenu.Item>
	{/if}
{/snippet}

{#snippet helpItem()}
	<DropdownMenu.Item class={menuItemClass}>
		{#snippet child({ props })}<a {...props} href={HELP_HREF}>
				<QuestionIcon size={20} aria-hidden="true" />{m.help.title}
			</a>{/snippet}
	</DropdownMenu.Item>
{/snippet}

<nav
	class="mobile-nav order-2 flex h-full w-full items-center border-t border-line/80 bg-reader px-2 pb-1 md:order-1 md:w-[4.25rem] md:flex-col md:justify-between md:border-t-0 md:border-r md:py-4"
	aria-label={m.mainNavigation}
>
	<div
		class="flex w-full flex-1 items-center justify-around md:w-auto md:flex-none md:flex-col md:gap-2"
	>
		<Tip
			content={unread > 0
				? m.unreadCount(m.subscriptions, unread)
				: m.subscriptions}
			shortcut="go.newPosts"
		>
			{#snippet trigger({ props })}<a
					{...props}
					href="/"
					class="{iconButton} {subscriptionsCurrent ? 'md:bg-accent-soft' : ''}"
					aria-label={unread > 0
						? m.unreadCount(m.subscriptions, unread)
						: m.subscriptions}
					aria-current={subscriptionsCurrent ? 'page' : undefined}
				>
					<BooksIcon
						size={24}
						weight={subscriptionsCurrent ? 'fill' : 'regular'}
						aria-hidden="true"
					/><span class={navLabel}>{m.subscriptions}</span>
					<CountBadge
						count={unread}
						label={m.unreadPosts(unread)}
						tooltip={false}
						class="absolute top-1 left-1/2 ml-1.5 ring-2 ring-reader md:top-0.5 md:left-auto md:right-0.5 md:ml-0"
					/>
				</a>{/snippet}
		</Tip>
		{#if searchEnabled}
			<Tip content={m.search.title} shortcut="search.open">
				{#snippet trigger({ props })}<a
						{...props}
						href={SEARCH_PATH}
						class="{iconButton} {view === 'search' ? 'md:bg-accent-soft' : ''}"
						aria-label={m.search.nav}
						aria-current={view === 'search' ? 'page' : undefined}
						data-search-link
						onclick={(event) => {
							if (!isPlainClick(event)) return
							event.preventDefault()
							onSearch()
						}}
					>
						<MagnifyingGlassIcon
							size={24}
							weight={view === 'search' ? 'bold' : 'regular'}
							aria-hidden="true"
						/><span class={navLabel}>{m.search.nav}</span>
					</a>{/snippet}
			</Tip>
		{/if}
		<Tip content={m.favorites} shortcut="go.favorites">
			{#snippet trigger({ props })}<a
					{...props}
					href="/?source=favorite"
					class="{iconButton} {view === 'favorite' ? 'md:bg-accent-soft' : ''}"
					aria-label={m.favorites}
					aria-current={view === 'favorite' ? 'page' : undefined}
				>
					<HeartIcon
						size={24}
						weight={view === 'favorite' ? 'fill' : 'regular'}
						aria-hidden="true"
					/><span class={navLabel}>{m.favorites}</span>
				</a>{/snippet}
		</Tip>
		<Tip content={m.later} shortcut="go.later">
			{#snippet trigger({ props })}<a
					{...props}
					href="/?source=later"
					class="{iconButton} {view === 'later' ? 'md:bg-accent-soft' : ''}"
					aria-label={m.later}
					aria-current={view === 'later' ? 'page' : undefined}
				>
					<ClockIcon
						size={24}
						weight={view === 'later' ? 'fill' : 'regular'}
						aria-hidden="true"
					/><span class={navLabel}>{m.later}</span>
				</a>{/snippet}
		</Tip>
		<div class="hidden md:block">
			<Tip content={m.addASubscription} shortcut="source.add">
				{#snippet trigger({ props })}<button
						{...props}
						type="button"
						class={iconButton}
						aria-label={m.addASubscription}
						aria-haspopup="dialog"
						aria-expanded={addOpen}
						onclick={onAdd}
					>
						<PlusIcon size={22} aria-hidden="true" />
					</button>{/snippet}
			</Tip>
		</div>
		<div class="flex min-w-0 flex-1 md:hidden">
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					class={iconButton}
					aria-label={m.live.more(notificationUnread)}
					data-mobile-more
				>
					<span
						class="grid size-8 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent"
						aria-hidden="true"
					>
						{initials(email)}
					</span>
					<CountBadge
						count={notificationUnread}
						label={m.live.unreadNotifications(notificationUnread)}
						tooltip={false}
						class="absolute top-1 left-1/2 ml-1.5 ring-2 ring-reader"
					/><span class={navLabel}>
						{m.more}
					</span>
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						class="{menuClass} w-72"
						side="top"
						align="end"
						sideOffset={8}
						onCloseAutoFocus={(event) => {
							if (addOpen) event.preventDefault()
						}}
					>
						<DropdownMenu.Group>
							<DropdownMenu.GroupHeading
								class="truncate px-3 py-2 text-sm text-muted"
							>
								{email}
							</DropdownMenu.GroupHeading>
							<DropdownMenu.Item class={menuItemClass}>
								{#snippet child({ props })}<a
										{...props}
										href="/notifications"
										aria-label={m.notifyFeed.bell(notificationUnread)}
										data-mobile-bell-menu
									>
										<BellIcon size={20} aria-hidden="true" /><span
											class="flex-1"
										>
											{m.notifyFeed.title}
										</span><CountBadge
											count={notificationUnread}
											label={m.live.unreadNotifications(notificationUnread)}
											tooltip={false}
										/>
									</a>{/snippet}
							</DropdownMenu.Item>
							<DropdownMenu.Item class={menuItemClass} onSelect={onAdd}>
								<PlusIcon size={20} aria-hidden="true" /><span class="flex-1">
									{m.addASubscription}
								</span><KeyHint action="source.add" variant="surface" />
							</DropdownMenu.Item>
							<DropdownMenu.Item class={menuItemClass}>
								{#snippet child({ props })}<a {...props} href="/settings">
										<GearIcon size={20} aria-hidden="true" /><span
											class="flex-1"
										>
											{m.settings}
										</span><KeyHint action="go.settings" variant="surface" />
									</a>{/snippet}
							</DropdownMenu.Item>
							{@render shortcutsItem()}
							{@render helpItem()}
							<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
							<DropdownMenu.Item
								class={menuItemClass}
								disabled={signingOut}
								onSelect={onSignOut}
							>
								<SignOutIcon size={20} aria-hidden="true" />{signingOut
									? m.signingOut
									: m.signOut}
							</DropdownMenu.Item>
						</DropdownMenu.Group>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</div>
	</div>
	<div class="hidden md:flex md:flex-col md:items-center md:gap-2">
		<FeedBell triggerClass={iconButton} />
		<DropdownMenu.Root>
			<DropdownMenu.Trigger class={iconButton} aria-label={m.accountMenu}>
				<span
					class="grid size-9 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent"
					aria-hidden="true"
				>
					{initials(email)}
				</span>
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content
					class={menuClass}
					side="right"
					align="end"
					sideOffset={8}
				>
					<DropdownMenu.Group>
						<DropdownMenu.GroupHeading
							class="max-w-64 truncate px-3 py-2 text-sm text-muted"
						>
							{email}
						</DropdownMenu.GroupHeading>
						<DropdownMenu.Item class={menuItemClass}>
							{#snippet child({ props })}<a {...props} href="/settings">
									<GearIcon size={20} aria-hidden="true" /><span class="flex-1">
										{m.settings}
									</span><KeyHint action="go.settings" variant="surface" />
								</a>{/snippet}
						</DropdownMenu.Item>
						{@render shortcutsItem()}
						{@render helpItem()}
						<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
						<DropdownMenu.Item
							class={menuItemClass}
							disabled={signingOut}
							onSelect={onSignOut}
						>
							<SignOutIcon size={20} aria-hidden="true" />{signingOut
								? m.signingOut
								: m.signOut}
						</DropdownMenu.Item>
					</DropdownMenu.Group>
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
	</div>
</nav>
