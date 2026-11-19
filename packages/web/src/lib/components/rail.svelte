<script lang="ts">
	import { Tooltip } from 'bits-ui'
	import {
		HeartIcon,
		ClockIcon,
		BooksIcon,
		MoonIcon,
		PlusIcon,
		SignOutIcon,
		SunIcon,
	} from 'phosphor-svelte'
	import { tooltipClass } from '#lib/reader/styles.ts'
	import { initials } from '#lib/reader/text.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'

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
		'flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1.5 text-muted transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent active:scale-[0.98] disabled:opacity-45 md:grid md:size-11 md:place-items-center md:rounded-xl md:p-0'
	const navLabel = 'text-[0.625rem] font-semibold leading-none md:sr-only'
</script>

<Tooltip.Provider delayDuration={280}>
	<nav
		class="mobile-nav order-2 flex h-full w-full items-center justify-between border-t border-line/80 bg-reader px-2 pb-1 md:order-1 md:w-[4.25rem] md:flex-col md:items-center md:border-t-0 md:border-r md:px-2 md:py-4"
		aria-label="Main navigation"
	>
		<div
			class="flex flex-[2] items-center justify-around md:flex-none md:flex-col md:gap-2"
		>
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}
						<a
							{...props}
							href="/"
							aria-label="Subscriptions"
							aria-current={view !== 'favorite' && view !== 'later'
								? 'page'
								: undefined}
							class="{iconButton} {view !== 'favorite' && view !== 'later'
								? 'bg-accent-soft text-accent'
								: ''}"
						>
							<BooksIcon size={22} weight="regular" aria-hidden="true" />
							<span class={navLabel}>Subscriptions</span>
						</a>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content side="top" sideOffset={8} class={tooltipClass}>
						Subscriptions
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<a
				href="/?source=favorite"
				class="{iconButton} {view === 'favorite'
					? 'bg-accent-soft text-accent'
					: ''}"
				aria-current={view === 'favorite' ? 'page' : undefined}
				aria-label="Favorites"
			>
				<HeartIcon
					size={22}
					weight={view === 'favorite' ? 'fill' : 'regular'}
					aria-hidden="true"
				/><span class={navLabel}> Favorites </span>
			</a>
			<a
				href="/?source=later"
				class="{iconButton} {view === 'later'
					? 'bg-accent-soft text-accent'
					: ''}"
				aria-current={view === 'later' ? 'page' : undefined}
				aria-label="Later"
			>
				<ClockIcon
					size={22}
					weight={view === 'later' ? 'fill' : 'regular'}
					aria-hidden="true"
				/><span class={navLabel}> Later </span>
			</a>

			<Tooltip.Root>
				<Tooltip.Trigger
					class="{iconButton} {addOpen ? 'bg-accent-soft text-accent' : ''}"
					aria-label="Add a subscription"
					aria-haspopup="dialog"
					aria-expanded={addOpen}
					onclick={onAdd}
				>
					<PlusIcon size={22} weight="regular" aria-hidden="true" />
					<span class={navLabel}>Add</span>
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content side="top" sideOffset={8} class={tooltipClass}>
						Add a subscription
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</div>

		<div
			class="flex flex-1 items-center justify-around md:flex-none md:flex-col md:gap-2"
		>
			<Tooltip.Root>
				<Tooltip.Trigger
					class={iconButton}
					aria-label={theme.dark ? 'Use light theme' : 'Use dark theme'}
					onclick={() => theme.toggle()}
				>
					{#if theme.dark}
						<SunIcon size={22} weight="regular" aria-hidden="true" />
						<span class={navLabel}>Light</span>
					{:else}
						<MoonIcon size={22} weight="regular" aria-hidden="true" />
						<span class={navLabel}>Dark</span>
					{/if}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content side="top" sideOffset={8} class={tooltipClass}>
						{theme.dark ? 'Use light theme' : 'Use dark theme'}
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<span
				class="hidden size-9 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent md:grid"
				aria-hidden="true"
			>
				{initials(email)}
			</span>

			<Tooltip.Root>
				<Tooltip.Trigger
					class={iconButton}
					aria-label="Sign out {email}"
					disabled={signingOut}
					onclick={onSignOut}
				>
					<SignOutIcon size={22} weight="regular" aria-hidden="true" />
					<span class={navLabel}>Sign out</span>
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="top"
						sideOffset={8}
						class="{tooltipClass} max-w-52"
					>
						<span class="block truncate text-canvas/70">{email}</span>
						Sign out
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</div>
	</nav>
</Tooltip.Provider>
