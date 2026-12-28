<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Tabs } from 'bits-ui'
	import type { DigestDetail, DigestSourceGroup } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostRow from '#lib/components/post-row.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import {
		unreadSummary,
		visibleGroups,
		type DigestFilter,
	} from '#lib/digests/state.ts'
	import { readerHref } from '#lib/reader/href.ts'
	import { listHasArtwork } from '#lib/reader/media.ts'
	import { segmentTabClass } from '#lib/reader/styles.ts'
	import { postCountLabel, sourceTitle } from '#lib/reader/text.ts'

	let {
		detail,
		filter,
		busy,
		onFilter,
		onToggle,
		onCollection,
	}: {
		detail: DigestDetail
		filter: DigestFilter
		busy: boolean
		onFilter: (filter: DigestFilter) => void
		onToggle: (postId: string) => void
		onCollection: (postId: string, collection: 'favorite' | 'later') => void
	} = $props()

	const headingId = $props.id()
	let counts = $derived(unreadSummary(detail))
	const tabClass = `flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold ${segmentTabClass}`
</script>

{#snippet groups(list: DigestSourceGroup[])}
	<div class="grid gap-4">
		{#each list as group, groupIndex (group.source.rssLink)}
			{@const name = sourceTitle(group.source.feedTitle, group.source.rssLink)}
			<section
				aria-labelledby="{headingId}-{groupIndex}"
				class="rounded-2xl border border-line/70 bg-reader"
			>
				<header
					class="flex items-center gap-3 border-b border-line/70 px-4 py-3"
				>
					<SourceArtwork
						imageUrl={group.source.imageUrl}
						kind={group.source.kind}
					/>
					<div class="min-w-0">
						<h2
							id="{headingId}-{groupIndex}"
							class="truncate text-base font-bold text-ink"
						>
							{name}
						</h2>
						<p class="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
							<KindIcon kind={group.source.kind} size={14} />
							{postCountLabel(group.posts.length)}
						</p>
					</div>
				</header>
				<ul class="px-2 py-1.5">
					{#each group.posts as item, index (item.postId)}
						<PostRow
							{item}
							{index}
							href={readerHref({
								kind: 'all',
								source: item.rssLink,
								post: item.postId,
							})}
							sourceName={name}
							sourceKind={group.source.kind}
							artwork={listHasArtwork(group.posts)}
							{busy}
							onToggle={() => onToggle(item.postId)}
							onCollection={(collection) =>
								onCollection(item.postId, collection)}
						/>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
{/snippet}

{#if detail.groups.length === 0}
	<EmptyState
		class="mt-6"
		illustration="posts"
		title={m.muting.allMuted}
		description={m.digests.allMutedDescription}
	/>
{:else}
	<Tabs.Root
		value={filter}
		onValueChange={(value) => onFilter(value === 'unread' ? 'unread' : 'all')}
		class="mt-6"
	>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<Tabs.List
				class="grid grid-cols-2 gap-0.5 rounded-xl bg-sunken/60 p-1"
				aria-label={m.digests.filterLabel}
			>
				<Tabs.Trigger value="all" class={tabClass}>{m.all}</Tabs.Trigger>
				<Tabs.Trigger value="unread" class={tabClass}>{m.unread}</Tabs.Trigger>
			</Tabs.List>
			<p class="text-sm font-semibold text-muted" aria-live="polite">
				{m.digests.unreadOf(counts.unread, counts.total)}
			</p>
		</div>
		<Tabs.Content value="all" class="mt-4 outline-none">
			{@render groups(detail.groups)}
		</Tabs.Content>
		<Tabs.Content value="unread" class="mt-4 outline-none">
			{#if counts.unread === 0}
				<EmptyState
					illustration="posts"
					title={m.digests.allReadTitle}
					description={m.digests.allReadDescription}
				/>
			{:else}
				{@render groups(visibleGroups(detail, 'unread'))}
			{/if}
		</Tabs.Content>
	</Tabs.Root>
{/if}
