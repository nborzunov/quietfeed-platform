<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { MagnifyingGlassIcon } from 'phosphor-svelte'
	import type { SubscriptionNotify } from '#lib/api.ts'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import { sourceTitle } from '#lib/reader/text.ts'
	import EmailToggle from './email-toggle.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	let {
		subscriptions,
		total,
		query,
		emailEnabled,
		onQuery,
		onChange,
	}: {
		/** Already filtered by the search. */
		subscriptions: SubscriptionNotify[]
		total: number
		query: string
		/** The global Email channel. */
		emailEnabled: boolean
		onQuery: (query: string) => void
		onChange: (
			rssLink: string,
			change: { notify?: boolean; email?: boolean },
		) => void
	} = $props()
</script>

{#if total === 0}
	<p class="p-5 text-base text-muted">{m.notify.noSubscriptions}</p>
{:else}
	<div class="p-5">
		<label class="relative block">
			<span class="sr-only">{m.notify.searchSubscriptions}</span>
			<MagnifyingGlassIcon
				class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
				size={17}
				aria-hidden="true"
			/>
			<input
				type="search"
				class="h-11 w-full rounded-xl border border-line/70 bg-sunken/35 pr-3 pl-9 text-base text-ink shadow-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15"
				placeholder={m.notify.searchSubscriptions}
				value={query}
				oninput={(event) => onQuery(event.currentTarget.value)}
			/>
		</label>
	</div>
	{#if subscriptions.length === 0}
		<p class="p-5 text-base text-muted">{m.notify.noMatches}</p>
	{:else}
		<ul class="divide-y divide-line/70">
			{#each subscriptions as subscription (subscription.rssLink)}
				{@const title = sourceTitle(
					subscription.feedTitle,
					subscription.rssLink,
				)}
				<li
					class="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 sm:flex-nowrap sm:gap-x-5"
				>
					<span class="flex min-w-0 flex-1 items-center gap-3">
						<SourceArtwork
							imageUrl={subscription.imageUrl}
							kind={subscription.kind}
						/>
						<span class="min-w-0 truncate text-base font-bold text-ink">
							{title}
						</span>
					</span>
					<div
						class="flex w-full flex-wrap items-center gap-x-6 pl-15 sm:w-auto sm:pl-0"
					>
						<ToggleSwitch
							checked={subscription.notify}
							label={m.notify.notifyCaption}
							accessibleLabel={m.notify.notifyFor(title)}
							onChange={(notify) => onChange(subscription.rssLink, { notify })}
						/>
						<EmailToggle
							checked={subscription.email}
							label={m.notify.emailCaption}
							accessibleLabel={m.notify.emailFor(title)}
							masked={!emailEnabled}
							showMaskNote={false}
							onChange={(email) => onChange(subscription.rssLink, { email })}
						/>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
{/if}
