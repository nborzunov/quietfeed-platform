<script lang="ts">
	import { keepWhileClosing } from '#lib/components/keep-while-closing.svelte.ts'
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
	import { createTreeDrag } from '#lib/topics/drag.ts'
	import { createTreeDragInput } from '#lib/topics/drag-input.ts'
	import {
		columnDropRow,
		columnRowKey,
		moveTargets,
		newTopicSlot,
		topicContents,
		type ColumnRow,
		type ColumnView,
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
		columnsByKind,
		topics,
		topicActions,
		ordered,
		showTopics,
		topicsAvailable,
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
		columnsByKind: Record<KindFilter, ColumnView>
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
		/** The Topics loaded: organizing (Move to…, drag, Organize…) is possible. */
		topicsAvailable: boolean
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

	/** Search or Unread only hides every Subscription. */
	let filteredOut = $derived(
		totalCount > 0 && columnsByKind.all.subscriptionCount === 0,
	)

	/** The Topic in the delete confirm, kept while the confirm animates closed. */
	const deletingTopic = keepWhileClosing(() => topics.deleting)
	/** Counted while the confirm is open; kept as they were while it closes. */
	const deleteCounts = keepWhileClosing(() =>
		topics.deleting ? topicContents(topics.tree, topics.deleting.id) : null,
	)

	/** Drag and drop in the column; the module decides where a drop lands. */
	const drag = createTreeDrag({
		tree: () => topics.tree,
		ordered: () => ordered,
		onMove: (dragged, to) => {
			if (dragged.type === 'topic') topicActions.moveTopic(dragged.id, to)
			else topicActions.moveSubscription(dragged.rssLink, to)
		},
	})
	let hover = $derived($drag.hover)

	const dragInput = createTreeDragInput(drag)
	let canDrag = $derived(
		topicsAvailable &&
			showTopics &&
			!busy &&
			!topics.saving &&
			topics.editing === null,
	)

	/** Each row's Topic id (null for a Subscription), for the New Topic field's place. */
	const topicIds = (rows: ColumnRow[]) =>
		rows.map((row) => (row.type === 'topic' ? row.topic.id : null))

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
		aria-label="{label}: {sourceCountLabel(
			columnsByKind[value].subscriptionCount,
		)}"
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

<!-- Unread Posts of a Subscription or Topic: a plain accent number (owner choice, PR #48 review). -->
{#snippet unreadCount(count: number)}
	<span class="text-sm font-bold text-accent tabular-nums" data-unread-count>
		{formatCount(count)}
	</span>
{/snippet}

{#snippet marker(row: ColumnRow)}
	{#if hover?.key === columnRowKey(row) && hover.zone !== 'into'}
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
	{@const into = hover?.key === columnRowKey(row) && hover.zone === 'into'}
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
		data-topic-drag-row
		draggable={canDrag}
		{@attach dragInput.row(
			() => columnDropRow(row, topics.tree),
			columnRowKey(row),
		)}
	>
		{@render marker(row)}
		<Tip
			content={row.expanded
				? m.topics.collapse(topic.name)
				: m.topics.expand(topic.name)}
			shortcut="topics.toggle"
		>
			{#snippet trigger({ props })}<button
					{...props}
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
				</button>{/snippet}
		</Tip>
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
				{#if row.unread > 0}{@render unreadCount(row.unread)}{/if}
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
	{@const pathLine = !showTopics && row.path.length > 0}
	{@const href = readerHref({ kind, source: feed.rssLink })}
	<li
		class={[
			'reveal-row motion-rise tree-indent relative flex items-stretch rounded-2xl transition-colors duration-(--duration-control) ease-control',
			feed.rssLink === source ? 'bg-accent-soft/65' : 'hover:bg-hover',
		]}
		style:--i={index}
		style:--depth={row.depth}
		data-subscription-row={name}
		data-topic-drag-row
		draggable={canDrag}
		{@attach dragInput.row(
			() => columnDropRow(row, topics.tree),
			columnRowKey(row),
		)}
	>
		{@render marker(row)}
		<a
			class="absolute inset-0 z-0 rounded-2xl"
			{href}
			aria-current={feed.rssLink === source ? 'page' : undefined}
			aria-label={sourceLinkLabel(feed, row.path)}
			draggable="false"
		></a>
		<div
			class={[
				'pointer-events-none relative z-0 flex min-w-0 flex-1 items-center gap-x-3 pl-3',
				compact ? 'min-h-13 py-1.5' : 'min-h-15 py-2',
			]}
			aria-hidden="true"
		>
			<SourceArtwork
				imageUrl={feed.imageUrl}
				kind={feed.kind}
				size={compact ? 'sm' : 'md'}
			/>
			<span class="min-w-0 flex-1">
				<!-- The site lives in the name's tooltip (DESIGN.md → Tooltips), so rows stay one line. The trigger is an unfocusable link to the same place, so a click still opens the Subscription. -->
				<span class="flex min-w-0 items-center gap-1.5">
					<Tip content={sourceHost(feed.rssLink)}>
						{#snippet trigger({ props })}<a
								{...props}
								{href}
								tabindex="-1"
								draggable="false"
								class={[
									'pointer-events-auto block min-w-0 truncate text-base',
									unread ? 'font-bold text-ink' : 'font-semibold text-muted',
								]}
								data-subscription-name
							>
								{name}
							</a>{/snippet}
					</Tip>
					{#if sourceArtworkUrl(feed.imageUrl, feed.kind)}
						<span class="shrink-0 text-muted">
							<KindIcon kind={feed.kind} size={14} />
						</span>
					{/if}
				</span>
				{#if pathLine}
					<span
						class="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted"
					>
						<FolderIcon size={14} class="shrink-0" />
						<span class="truncate" data-topic-path>
							{m.topics.path(row.path)}
						</span>
					</span>
				{/if}
			</span>
		</div>
		<div
			class="pointer-events-none relative z-0 flex shrink-0 items-center gap-2 pl-2"
			aria-hidden="true"
		>
			{#if feed.notify}
				<BellIcon size={16} weight="fill" class="text-accent" />
			{/if}
			{#if unread}{@render unreadCount(feed.unreadCount)}{/if}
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
				move={topicsAvailable
					? {
							targets: moveTargets(topics.tree, {
								type: 'subscription',
								rssLink: feed.rssLink,
							}),
							onMove: (parentId) =>
								topicActions.moveSubscription(feed.rssLink, { parentId }),
							onNewTopic: () => topicActions.startCreate(null, feed.rssLink),
						}
					: undefined}
			/>
		</div>
	</li>
{/snippet}

{#snippet rows(list: ColumnRow[], emptyLabel: string)}
	{@const createAt = newTopicSlot(topicIds(list), topics.editing)}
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
			<ScrollArea.Viewport class="h-full w-full" data-column-viewport>
				<ul
					class="grid min-h-full content-start gap-1 px-3 py-2"
					aria-label={m.subscriptions}
					{@attach dragInput.list}
				>
					{#if createAt === -1}
						{@render newTopicRow(0)}
					{/if}
					{#each list as row, index (columnRowKey(row))}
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
							disabled={!topicsAvailable}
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
			{@render rows(columnsByKind.all.rows, m.noSubscriptionsYet)}
		</div>
	{:else}
		<Tabs.Content value="all" class="kind-panel min-h-0 flex-1">
			{@render rows(columnsByKind.all.rows, m.noSubscriptionsYet)}
		</Tabs.Content>
		<Tabs.Content value="posts" class="kind-panel min-h-0 flex-1">
			{@render rows(
				columnsByKind.posts.rows,
				totalCount === 0 ? m.noSubscriptionsYet : m.noPostSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="video" class="kind-panel min-h-0 flex-1">
			{@render rows(
				columnsByKind.video.rows,
				totalCount === 0 ? m.noSubscriptionsYet : m.noVideoSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="podcast" class="kind-panel min-h-0 flex-1">
			{@render rows(
				columnsByKind.podcast.rows,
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
	title={m.topics.deleteTitle(deletingTopic.current?.name ?? '')}
	description={m.topics.deleteDescription(
		deleteCounts.current?.topics ?? 0,
		deleteCounts.current?.subscriptions ?? 0,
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
