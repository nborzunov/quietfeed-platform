<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	import { DropdownMenu, Tooltip } from 'bits-ui'
	import {
		GearIcon,
		HeartIcon,
		ClockIcon,
		BooksIcon,
		MoonIcon,
		PlusIcon,
		SignOutIcon,
		SunIcon,
		DotsThreeIcon,
	} from 'phosphor-svelte'
	import { initials } from '#lib/reader/text.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'
	import { menuClass, menuItemClass } from '#lib/reader/styles.ts'
	let {
		view,
		email,
		addOpen,
		signingOut,
		onAdd,
		onSignOut,
	}: {
		view: string
		email: string
		addOpen: boolean
		signingOut: boolean
		onAdd: () => void
		onSignOut: () => void
	} = $props()
	const iconButton =
		'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-muted transition-colors hover:text-ink aria-[current=page]:text-accent disabled:opacity-45 md:grid md:size-11 md:min-h-0 md:flex-none md:place-items-center md:p-0 md:hover:bg-hover'
	const navLabel = 'text-xs font-semibold leading-none md:sr-only'
</script>

<Tooltip.Provider delayDuration={280}>
	<nav
		class="mobile-nav order-2 flex h-full w-full items-center border-t border-line/80 bg-reader px-2 pb-1 md:order-1 md:w-[4.25rem] md:flex-col md:justify-between md:border-t-0 md:border-r md:py-4"
		aria-label={m.mainNavigation}
	>
		<div
			class="flex w-full flex-1 items-center justify-around md:w-auto md:flex-none md:flex-col md:gap-2"
		>
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}<a
							{...props}
							href="/"
							class="{iconButton} {view !== 'favorite' && view !== 'later'
								? 'md:bg-accent-soft'
								: ''}"
							aria-label={m.subscriptions}
							aria-current={view !== 'favorite' && view !== 'later'
								? 'page'
								: undefined}
						>
							<BooksIcon
								size={24}
								weight={view !== 'favorite' && view !== 'later'
									? 'fill'
									: 'regular'}
								aria-hidden="true"
							/><span class={navLabel}>{m.subscriptions}</span>
						</a>{/snippet}
				</Tooltip.Trigger><TooltipContent>{m.subscriptions}</TooltipContent>
			</Tooltip.Root>
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}<a
							{...props}
							href="/?source=favorite"
							class="{iconButton} {view === 'favorite'
								? 'md:bg-accent-soft'
								: ''}"
							aria-label={m.favorites}
							aria-current={view === 'favorite' ? 'page' : undefined}
						>
							<HeartIcon
								size={24}
								weight={view === 'favorite' ? 'fill' : 'regular'}
								aria-hidden="true"
							/><span class={navLabel}>{m.favorites}</span>
						</a>{/snippet}
				</Tooltip.Trigger><TooltipContent>{m.favorites}</TooltipContent>
			</Tooltip.Root>
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}<a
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
				</Tooltip.Trigger><TooltipContent>{m.later}</TooltipContent>
			</Tooltip.Root>
			<div class="hidden md:block">
				<Tooltip.Root>
					<Tooltip.Trigger
						class={iconButton}
						aria-label={m.addASubscription}
						aria-haspopup="dialog"
						aria-expanded={addOpen}
						onclick={onAdd}
					>
						<PlusIcon size={22} aria-hidden="true" />
					</Tooltip.Trigger><TooltipContent>
						{m.addASubscription}
					</TooltipContent>
				</Tooltip.Root>
			</div>
			<div class="flex min-w-0 flex-1 md:hidden">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger class={iconButton} aria-label={m.more}>
						<DotsThreeIcon size={24} aria-hidden="true" /><span
							class={navLabel}
						>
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
								<DropdownMenu.Item class={menuItemClass} onSelect={onAdd}>
									<PlusIcon size={20} aria-hidden="true" />{m.addASubscription}
								</DropdownMenu.Item>
								<DropdownMenu.Item
									class={menuItemClass}
									onSelect={() => theme.toggle()}
								>
									{#if theme.dark}<SunIcon
											size={20}
											aria-hidden="true"
										/>{:else}<MoonIcon
											size={20}
											aria-hidden="true"
										/>{/if}{theme.dark ? m.useLightTheme : m.useDarkTheme}
								</DropdownMenu.Item>
								<DropdownMenu.Item class={menuItemClass}>
									{#snippet child({ props })}<a {...props} href="/settings">
											<GearIcon size={20} aria-hidden="true" />{m.settings}
										</a>{/snippet}
								</DropdownMenu.Item>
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
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}<a
							{...props}
							href="/settings"
							class={iconButton}
							aria-label={m.settings}
						>
							<GearIcon size={22} aria-hidden="true" /><span class="sr-only">
								{m.settings}
							</span>
						</a>{/snippet}
				</Tooltip.Trigger><TooltipContent>{m.settings}</TooltipContent>
			</Tooltip.Root>
			<Tooltip.Root>
				<Tooltip.Trigger
					class={iconButton}
					aria-label={theme.dark ? m.useLightTheme : m.useDarkTheme}
					onclick={() => theme.toggle()}
				>
					{#if theme.dark}<SunIcon
							size={22}
							aria-hidden="true"
						/>{:else}<MoonIcon size={22} aria-hidden="true" />{/if}
				</Tooltip.Trigger><TooltipContent>
					{theme.dark ? m.useLightTheme : m.useDarkTheme}
				</TooltipContent>
			</Tooltip.Root>
			<span
				class="grid size-9 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent"
				aria-hidden="true"
			>
				{initials(email)}
			</span>
			<Tooltip.Root>
				<Tooltip.Trigger
					class={iconButton}
					aria-label={m.signOutAccount(email)}
					disabled={signingOut}
					onclick={onSignOut}
				>
					<SignOutIcon size={22} aria-hidden="true" />
				</Tooltip.Trigger><TooltipContent class="max-w-52">
					<span class="block truncate text-canvas/70">{email}</span>{m.signOut}
				</TooltipContent>
			</Tooltip.Root>
		</div>
	</nav>
</Tooltip.Provider>
