<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import Tip from '#lib/components/tip.svelte'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import type { Snippet } from 'svelte'
	import { Dialog, ScrollArea, Tabs } from 'bits-ui'
	import CountBadge from '#lib/components/count-badge.svelte'
	import {
		BellIcon,
		CaretDownIcon,
		CaretRightIcon,
		FolderIcon,
		FolderOpenIcon,
		PlusIcon,
		TrashIcon,
		TrayIcon,
		TreeStructureIcon,
	} from 'phosphor-svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import TopicMenu from '#lib/components/topics/topic-menu.svelte'
	import TopicNameField from '#lib/components/topics/topic-name-field.svelte'
	import {
		dropDestination,
		dropZone,
		type DropRow,
		type DropZone,
	} from '#lib/topics/drop.ts'
	import {
		moveTargets,
		topicContents,
		type ColumnRow,
	} from '#lib/topics/tree.ts'
	import type { TopicState, TopicsView } from '#lib/topics/state.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import SourceRowActions from '#lib/components/notifications/source-row-actions.svelte'
	import { readerHref, topicView, type KindFilter } from '#lib/reader/href.ts'
	import { kindLabel, sourceHost, sourceTitle } from '#lib/reader/text.ts'
	import {
		dangerButtonClass,
		iconButtonClass,
		primaryButtonClass,
		quietButtonClass,
		segmentTabClass,
	} from '#lib/reader/styles.ts'
	import LoadError from '#lib/components/load-error.svelte'
	import { sourceArtworkUrl } from '#lib/reader/media.ts'
	import { formatCount } from '#lib/reader/count.ts'

	let {
		rowsByKind,
		topics,
		topicActions,
		ordered,
		showTopics,
		kind,
		source,
		onSelectKind,
		error,
		busy,
		onRetry,
		onAdd,
		onUnsubscribe,
		emailEnabled,
		onNotify,
		toolbar,
		totalCount,
		notificationUnread,
		unreadTotal,
		newPostsOpen,
		primary,
	}: {
		/** Unread Posts across active Subscriptions, on the New posts control. */
		unreadTotal: number
		/** New posts is the open Post list: its control looks selected. */
		newPostsOpen: boolean
		/** The column is the page's main view (mobile Subscriptions list, empty library). */
		primary: boolean
		/** Unread Notifications; shown on the mobile header bell. */
		notificationUnread: number
		toolbar: Snippet
		totalCount: number
		/** The column's rows for each Kind tab (filters, search and sort applied). */
		rowsByKind: Record<KindFilter, ColumnRow[]>
		topics: TopicsView
		topicActions: Pick<
			TopicState,
			| 'toggle'
			| 'startCreate'
			| 'startRename'
			| 'submitName'
			| 'cancelEdit'
			| 'moveTopic'
			| 'moveSubscription'
			| 'requestDelete'
			| 'cancelDelete'
			| 'confirmDelete'
			| 'openStructure'
		>
		/** "Organized list" in the tree: drops between rows set the order. */
		ordered: boolean
		/** The tree (on) or the flat list with Topic paths (off). */
		showTopics: boolean
		kind: KindFilter
		source: string
		onSelectKind: (kind: string) => void
		error: string | null
		busy: boolean
		/** Loads the Subscriptions again after `error`. */
		onRetry: () => void
		onAdd: () => void
		onUnsubscribe: (rssLink: string) => void
		emailEnabled: boolean
		onNotify: (
			rssLink: string,
			change: { notify?: boolean; email?: boolean },
		) => void
	} = $props()

	const kindOrder: KindFilter[] = ['all', 'posts', 'video', 'podcast']
	/** Which side the next Kind list slides in from: 1 right, -1 left. */
	let kindShift = $state(0)

	const subscriptionCount = (rows: ColumnRow[]) =>
		rows.filter((row) => row.type === 'subscription').length
	let counts = $derived({
		all: subscriptionCount(rowsByKind.all),
		posts: subscriptionCount(rowsByKind.posts),
		video: subscriptionCount(rowsByKind.video),
		podcast: subscriptionCount(rowsByKind.podcast),
	})
	/** Search or Unread only hides every Subscription. */
	let filteredOut = $derived(totalCount > 0 && counts.all === 0)

	/** Drag and drop: the row being dragged and where it would land. */
	let dragging = $state<DropRow | null>(null)
	let hover = $state<{ key: string; zone: DropZone } | null>(null)
	let deleteCounts = $derived(
		topics.deleting
			? topicContents(topics.tree, topics.deleting.id)
			: { topics: 0, subscriptions: 0 },
	)

	const rowKey = (row: ColumnRow) =>
		row.type === 'topic' ? `topic:${row.topic.id}` : `feed:${row.feed.rssLink}`

	/** The row as drag and drop sees it: its level and organized index. */
	function dropRowOf(row: ColumnRow): DropRow {
		if (row.type === 'topic')
			return {
				type: 'topic',
				id: row.topic.id,
				parentId: row.topic.parentId,
				index: row.topic.position,
			}
		const place = topics.tree.subscriptions.find(
			(entry) => entry.rssLink === row.feed.rssLink,
		)
		return {
			type: 'subscription',
			rssLink: row.feed.rssLink,
			parentId: row.topicId,
			index: place?.position ?? Number.MAX_SAFE_INTEGER,
		}
	}

	function zoneFor(row: ColumnRow, event: DragEvent): DropZone {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
		const zone = dropZone(row.type, event.clientY - box.top, box.height)
		// Without the organized order a drop only chooses the level.
		if (!ordered && zone !== 'into')
			return row.type === 'topic' ? 'into' : 'after'
		return zone
	}

	function move(
		dragged: DropRow,
		to: { parentId: string | null; index?: number },
	) {
		const destination = ordered ? to : { parentId: to.parentId }
		if (dragged.type === 'topic')
			topicActions.moveTopic(dragged.id, destination)
		else topicActions.moveSubscription(dragged.rssLink, destination)
	}

	function drop(row: ColumnRow | null, event: DragEvent) {
		event.preventDefault()
		event.stopPropagation()
		const dragged = dragging
		const zone = hover?.zone ?? 'after'
		dragging = null
		hover = null
		if (!dragged) return
		if (!row) {
			if (dragged.parentId !== null) move(dragged, { parentId: null })
			return
		}
		const destination = dropDestination(
			topics.tree,
			dragged,
			dropRowOf(row),
			zone,
		)
		if (destination) move(dragged, destination)
	}

	const dragHandlers = (row: ColumnRow) => ({
		draggable: showTopics && !busy && !topics.saving && topics.editing === null,
		ondragstart: (event: DragEvent) => {
			dragging = dropRowOf(row)
			event.dataTransfer?.setData('text/plain', rowKey(row))
			if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
		},
		ondragover: (event: DragEvent) => {
			if (!dragging) return
			event.preventDefault()
			event.stopPropagation()
			hover = { key: rowKey(row), zone: zoneFor(row, event) }
		},
		ondrop: (event: DragEvent) => drop(row, event),
		ondragend: () => {
			dragging = null
			hover = null
		},
	})

	/** Where a New Topic field goes: first in its parent's level. */
	function creatingAfter(rows: ColumnRow[]): number | null {
		const editing = topics.editing
		if (editing?.mode !== 'create') return null
		if (editing.parentId === null) return -1
		const index = rows.findIndex(
			(row) => row.type === 'topic' && row.topic.id === editing.parentId,
		)
		return index === -1 ? -1 : index
	}

	function sourceCountLabel(count: number): string {
		return m.subscriptionCount(count)
	}

	function sourceLinkLabel(feed: TimelineFeed, path: string[]): string {
		const opened = m.openSubscription(
			kindLabel(feed.kind),
			sourceTitle(feed.feedTitle, feed.rssLink),
		)
		const label =
			!showTopics && path.length > 0
				? `${opened}, ${m.topics.inTopic(m.topics.path(path))}`
				: opened
		const counted =
			feed.unreadCount > 0 ? m.unreadCount(label, feed.unreadCount) : label
		return feed.notify ? `${counted}, ${m.notify.notificationsOn}` : counted
	}
</script>

{#snippet tab(value: KindFilter, label: string)}
	<Tabs.Trigger
		{value}
		aria-label="{label}: {sourceCountLabel(counts[value])}"
		class="flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-semibold {segmentTabClass}"
	>
		<KindIcon kind={value} size={15} />
		<span>{label}</span>
	</Tabs.Trigger>
{/snippet}

{#snippet newTopicRow(depth: number)}
	<li
		class="tree-indent flex min-h-12 items-center gap-2 rounded-2xl bg-hover px-3"
		style:--depth={depth}
	>
		<FolderIcon size={18} class="shrink-0 text-muted" aria-hidden="true" />
		<TopicNameField
			label={m.topics.newTopicName}
			disabled={topics.saving}
			onSubmit={topicActions.submitName}
			onCancel={topicActions.cancelEdit}
		/>
	</li>
{/snippet}

{#snippet marker(row: ColumnRow)}
	{#if hover?.key === rowKey(row) && hover.zone !== 'into'}
		<span
			class={[
				'pointer-events-none absolute inset-x-2 z-20 h-0.5 rounded-full bg-accent',
				hover.zone === 'before' ? '-top-0.5' : '-bottom-0.5',
			]}
			aria-hidden="true"
		>
			<span
				class="absolute -top-1 -left-1 size-2.5 rounded-full border-2 border-accent bg-reader"
			></span>
		</span>
	{/if}
{/snippet}

{#snippet topicRow(row: Extract<ColumnRow, { type: 'topic' }>, index: number)}
	{@const topic = row.topic}
	{@const view = topicView(topic.id)}
	{@const selected = view === source}
	{@const into = hover?.key === rowKey(row) && hover.zone === 'into'}
	{@const renaming =
		topics.editing?.mode === 'rename' && topics.editing.topicId === topic.id}
	<li
		class={[
			'reveal-row motion-rise tree-indent relative flex min-h-12 items-center rounded-2xl transition-colors duration-(--duration-control) ease-control',
			into
				? 'bg-accent-soft/65 ring-2 ring-accent ring-inset'
				: selected
					? 'bg-accent-soft/65'
					: 'hover:bg-hover',
		]}
		style:--i={index}
		style:--depth={row.depth}
		data-topic-row={topic.name}
		data-topic-id={topic.id}
		{...dragHandlers(row)}
	>
		{@render marker(row)}
		<button
			type="button"
			class="relative z-10 grid h-11 w-10 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-(--duration-control) ease-control hover:bg-hover hover:text-ink"
			aria-expanded={row.expanded}
			aria-label={row.expanded
				? m.topics.collapse(topic.name)
				: m.topics.expand(topic.name)}
			data-topic-toggle={topic.id}
			onclick={() => topicActions.toggle(topic.id)}
		>
			{#if row.expanded}<CaretDownIcon
					size={16}
					aria-hidden="true"
				/>{:else}<CaretRightIcon size={16} aria-hidden="true" />{/if}
		</button>
		{#if renaming}
			<div class="flex min-w-0 flex-1 items-center gap-2 pr-2">
				<FolderOpenIcon
					size={18}
					class="shrink-0 text-muted"
					aria-hidden="true"
				/>
				<TopicNameField
					value={topic.name}
					label={m.topics.topicName}
					disabled={topics.saving}
					onSubmit={topicActions.submitName}
					onCancel={topicActions.cancelEdit}
				/>
			</div>
		{:else}
			<a
				class="absolute inset-0 z-0 rounded-2xl"
				href={readerHref({ kind, source: view })}
				aria-current={selected ? 'page' : undefined}
				aria-label={m.topics.openTopic(topic.name, row.unread)}
				draggable="false"
			></a>
			<div
				class="pointer-events-none relative z-0 flex min-w-0 flex-1 items-center gap-2"
				aria-hidden="true"
			>
				{#if row.expanded}<FolderOpenIcon
						size={18}
						class="shrink-0 text-muted"
					/>{:else}<FolderIcon size={18} class="shrink-0 text-muted" />{/if}
				<span
					class={[
						'truncate text-base',
						row.unread > 0 ? 'font-bold text-ink' : 'font-semibold text-muted',
					]}
				>
					{topic.name}
				</span>
			</div>
			<div
				class="pointer-events-none relative z-0 flex shrink-0 items-center pl-2"
				aria-hidden="true"
			>
				{#if row.unread > 0}
					<span class="text-sm font-bold text-accent tabular-nums">
						{formatCount(row.unread)}
					</span>
				{/if}
			</div>
			<div class="reveal-actions relative z-10 flex items-center pr-1.5">
				<TopicMenu
					name={topic.name}
					targets={moveTargets(topics.tree, { type: 'topic', id: topic.id })}
					disabled={busy || topics.saving}
					onNewTopic={() => topicActions.startCreate(topic.id)}
					onRename={() => topicActions.startRename(topic.id)}
					onMove={(parentId) => topicActions.moveTopic(topic.id, { parentId })}
					onEditStructure={() => topicActions.openStructure(topic.id)}
					onDelete={() => topicActions.requestDelete(topic.id)}
				/>
			</div>
		{/if}
	</li>
{/snippet}

{#snippet subscriptionRow(
	row: Extract<ColumnRow, { type: 'subscription' }>,
	index: number,
)}
	{@const feed = row.feed}
	{@const name = sourceTitle(feed.feedTitle, feed.rssLink)}
	{@const unread = feed.unreadCount > 0}
	{@const compact = row.depth > 0}
	<li
		class={[
			'reveal-row motion-rise tree-indent relative flex items-stretch rounded-2xl transition-colors duration-(--duration-control) ease-control',
			feed.rssLink === source ? 'bg-accent-soft/65' : 'hover:bg-hover',
		]}
		style:--i={index}
		style:--depth={row.depth}
		data-subscription-row={name}
		{...dragHandlers(row)}
	>
		{@render marker(row)}
		<a
			class="absolute inset-0 z-0 rounded-2xl"
			href={readerHref({ kind, source: feed.rssLink })}
			aria-current={feed.rssLink === source ? 'page' : undefined}
			aria-label={sourceLinkLabel(feed, row.path)}
			draggable="false"
		></a>
		<div
			class={[
				'pointer-events-none relative z-0 min-w-0 flex-1 items-center gap-x-3 pl-3',
				compact
					? 'flex min-h-15 py-2'
					: 'grid min-h-[4.5rem] grid-cols-[3rem_minmax(0,1fr)] py-3',
			]}
			aria-hidden="true"
		>
			<SourceArtwork
				imageUrl={feed.imageUrl}
				kind={feed.kind}
				size={compact ? 'sm' : 'md'}
			/>
			<span class="min-w-0 flex-1">
				<span
					class={[
						'block truncate text-base',
						unread ? 'font-bold text-ink' : 'font-semibold text-muted',
					]}
				>
					{name}
				</span>
				<span
					class="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted"
				>
					{#if !showTopics && row.path.length > 0}
						<FolderIcon size={14} class="shrink-0" />
						<span class="truncate" data-topic-path>
							{m.topics.path(row.path)}
						</span>
					{:else}
						{#if sourceArtworkUrl(feed.imageUrl, feed.kind)}
							<KindIcon kind={feed.kind} size={14} />
						{/if}
						<span class="truncate">{sourceHost(feed.rssLink)}</span>
					{/if}
				</span>
			</span>
		</div>
		<div
			class="pointer-events-none relative z-0 flex shrink-0 items-center gap-2 pl-2"
			aria-hidden="true"
		>
			{#if feed.notify}
				<BellIcon size={16} weight="fill" class="text-accent" />
			{/if}
			{#if unread}
				<span class="text-sm font-bold text-accent tabular-nums">
					{formatCount(feed.unreadCount)}
				</span>
			{/if}
		</div>
		<div class="reveal-actions relative z-10 flex items-center pr-1.5">
			<SourceRowActions
				disabled={busy}
				sourceName={name}
				label={m.subscriptionActionsFor(name)}
				notify={feed.notify}
				email={feed.notifyEmail}
				{emailEnabled}
				onNotifyChange={(change) => onNotify(feed.rssLink, change)}
				onUnsubscribe={() => onUnsubscribe(feed.rssLink)}
				move={{
					targets: moveTargets(topics.tree, {
						type: 'subscription',
						rssLink: feed.rssLink,
					}),
					onMove: (parentId) =>
						topicActions.moveSubscription(feed.rssLink, { parentId }),
					onNewTopic: () => topicActions.startCreate(null, feed.rssLink),
				}}
			/>
		</div>
	</li>
{/snippet}

{#snippet rows(list: ColumnRow[], emptyLabel: string)}
	{@const createAt = creatingAfter(list)}
	{#if error}
		<div class="h-full"></div>
	{:else if list.length === 0 && createAt === null}
		<EmptyState
			class="grid h-full place-items-center overflow-y-auto"
			illustration={filteredOut ? 'search' : 'subscriptions'}
			title={filteredOut ? m.noMatchingSubscriptions : emptyLabel}
			description={filteredOut
				? m.tryAnotherSearchOrClearYourFilters
				: m.addAYouTubeChannelASpotifyShowOrAnRSSLink}
		>
			{#if !filteredOut}
				<button type="button" class={primaryButtonClass} onclick={onAdd}>
					{m.addASubscription}<ButtonIcon>
						<PlusIcon size={17} aria-hidden="true" />
					</ButtonIcon>
				</button>
			{/if}
		</EmptyState>
	{:else}
		<ScrollArea.Root class="h-full">
			<ScrollArea.Viewport class="h-full w-full">
				<ul
					class="grid min-h-full content-start gap-1 px-3 py-2"
					aria-label={m.subscriptions}
					ondragover={(event) => {
						if (!dragging) return
						event.preventDefault()
						hover = null
					}}
					ondrop={(event) => drop(null, event)}
				>
					{#if createAt === -1}
						{@render newTopicRow(0)}
					{/if}
					{#each list as row, index (rowKey(row))}
						{#if row.type === 'topic'}
							{@render topicRow(row, index)}
						{:else}
							{@render subscriptionRow(row, index)}
						{/if}
						{#if createAt === index && row.type === 'topic'}
							{@render newTopicRow(row.depth + 1)}
						{/if}
					{/each}
				</ul>
			</ScrollArea.Viewport>
			<ScrollArea.Scrollbar
				orientation="vertical"
				class="flex w-2 touch-none p-0.5 select-none"
			>
				<ScrollArea.Thumb class="flex-1 rounded-full bg-faint" />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	{/if}
{/snippet}

<Tabs.Root
	value={kind}
	onValueChange={(next) => {
		kindShift =
			kindOrder.indexOf(next as KindFilter) > kindOrder.indexOf(kind) ? 1 : -1
		onSelectKind(next)
	}}
	style="--kind-shift: {kindShift}"
	class="flex h-full min-h-0 flex-col"
>
	<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3">
		<div class="flex items-center justify-between gap-3">
			{#if primary}
				<h1 class="text-xl font-bold text-ink">{m.subscriptions}</h1>
			{:else}
				<p class="text-xl font-bold text-ink">{m.subscriptions}</p>
			{/if}
			<div class="flex items-center gap-1">
				<a
					href="/notifications"
					class="relative grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98] md:hidden"
					aria-label={m.notifyFeed.bell(notificationUnread)}
					data-mobile-bell
				>
					<BellIcon size={22} weight="regular" aria-hidden="true" />
					<CountBadge
						count={notificationUnread}
						label={m.unreadPosts(notificationUnread)}
						tooltip={false}
						class="absolute top-0 right-0 ring-2 ring-canvas"
					/>
				</a>
				<Tip content={m.newPosts} side="bottom" shortcut="go.newPosts">
					{#snippet trigger({ props })}<a
							{...props}
							href={readerHref({ kind })}
							class={[
								iconButtonClass,
								'relative',
								newPostsOpen &&
									'bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent',
							]}
							aria-label={unreadTotal > 0
								? m.newPostsWithUnread(unreadTotal)
								: m.newPosts}
							aria-current={newPostsOpen ? 'page' : undefined}
							data-new-posts-control
						>
							<TrayIcon
								size={21}
								weight={newPostsOpen ? 'fill' : 'regular'}
								aria-hidden="true"
							/>
							<CountBadge
								count={unreadTotal}
								label={m.unreadPosts(unreadTotal)}
								tooltip={false}
								class="absolute top-0 right-0 ring-2 ring-canvas"
							/>
						</a>{/snippet}
				</Tip>
				<Tip
					content={m.topics.organizeLabel}
					side="bottom"
					shortcut="topics.organize"
				>
					{#snippet trigger({ props })}<button
							{...props}
							type="button"
							class={iconButtonClass}
							aria-label={m.topics.organizeLabel}
							data-organize
							onclick={() => topicActions.openStructure(null)}
						>
							<TreeStructureIcon
								size={20}
								weight="regular"
								aria-hidden="true"
							/>
						</button>{/snippet}
				</Tip>
				<Tip content={m.addASubscription} side="bottom" shortcut="source.add">
					{#snippet trigger({ props })}<button
							{...props}
							type="button"
							class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98]"
							aria-label={m.addASubscription}
							onclick={onAdd}
						>
							<PlusIcon size={20} weight="regular" aria-hidden="true" />
						</button>{/snippet}
				</Tip>
			</div>
		</div>
		{#if totalCount > 0 || error}
			<Tabs.List
				class="mt-4 grid grid-cols-4 gap-0.5 rounded-xl bg-sunken/60 p-1"
				aria-label={m.filterSubscriptionsByKind}
			>
				{@render tab('all', m.all)}
				{@render tab('posts', m.posts)}
				{@render tab('video', m.video)}
				{@render tab('podcast', m.podcast)}
			</Tabs.List>
			{@render toolbar()}
		{/if}
		{#if error}
			<LoadError class="mt-4" message={error} {busy} {onRetry} />
		{/if}
	</header>

	{#if totalCount === 0 && !error}
		<div class="min-h-0 flex-1">
			{@render rows(rowsByKind.all, m.noSubscriptionsYet)}
		</div>
	{:else}
		<Tabs.Content value="all" class="kind-panel min-h-0 flex-1">
			{@render rows(rowsByKind.all, m.noSubscriptionsYet)}
		</Tabs.Content>
		<Tabs.Content value="posts" class="kind-panel min-h-0 flex-1">
			{@render rows(
				rowsByKind.posts,
				totalCount === 0 ? m.noSubscriptionsYet : m.noPostSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="video" class="kind-panel min-h-0 flex-1">
			{@render rows(
				rowsByKind.video,
				totalCount === 0 ? m.noSubscriptionsYet : m.noVideoSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="podcast" class="kind-panel min-h-0 flex-1">
			{@render rows(
				rowsByKind.podcast,
				totalCount === 0 ? m.noSubscriptionsYet : m.noPodcastSubscriptions,
			)}
		</Tabs.Content>
	{/if}
</Tabs.Root>

<ConfirmDialog
	open={topics.deleting !== null}
	onOpenChange={(open) => {
		if (!open) topicActions.cancelDelete()
	}}
	title={m.topics.deleteTitle(topics.deleting?.name ?? '')}
	description={m.topics.deleteDescription(
		deleteCounts.topics,
		deleteCounts.subscriptions,
	)}
	onSubmit={() => void topicActions.confirmDelete()}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.topics.keepTopic}
		</Dialog.Close>
		<button type="submit" class={dangerButtonClass}>
			<span>{m.topics.deleteTopic}</span>
			<TrashIcon size={17} weight="regular" aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
