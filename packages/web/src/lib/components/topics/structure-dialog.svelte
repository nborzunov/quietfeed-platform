<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog, DropdownMenu } from 'bits-ui'
	import {
		ArrowDownIcon,
		ArrowUpIcon,
		CaretDownIcon,
		CaretRightIcon,
		DotsSixVerticalIcon,
		DotsThreeIcon,
		FolderIcon,
		FolderOpenIcon,
		FolderPlusIcon,
		PencilSimpleIcon,
		TrashIcon,
		XIcon,
	} from 'phosphor-svelte'
	import type { TimelineFeed, TopicDestination } from '#lib/api.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import MoveToMenu from './move-to-menu.svelte'
	import TopicNameField from './topic-name-field.svelte'
	import {
		changeCount,
		draftMoveTargets,
		draftRows,
		dropRow,
		type DraftRow,
	} from '#lib/topics/draft.ts'
	import {
		dropDestination,
		dropZone,
		type DropRow,
		type DropZone,
	} from '#lib/topics/drop.ts'
	import type { StructureDialog, StructureView } from '#lib/topics/structure.ts'
	import type { MoveItem } from '#lib/topics/tree.ts'
	import { sourceTitle } from '#lib/reader/text.ts'
	import {
		dangerButtonClass,
		dangerMenuItemClass,
		iconButtonClass,
		menuClass,
		menuItemClass,
		primaryButtonClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'

	/**
	 * Organize Subscriptions: the Topic tree as a draft with drag and drop and
	 * row menus. Changes apply on Save; the state module owns the draft and
	 * the confirmations.
	 */
	let {
		view,
		actions,
		feeds,
		saving,
		message,
	}: {
		view: StructureView
		actions: Pick<
			StructureDialog,
			| 'toggle'
			| 'startCreate'
			| 'startRename'
			| 'submitName'
			| 'cancelEdit'
			| 'move'
			| 'remove'
			| 'restore'
			| 'requestClose'
			| 'discard'
			| 'keepEditing'
			| 'requestSave'
			| 'confirmSave'
		>
		feeds: TimelineFeed[]
		saving: boolean
		/** Why the last Save failed. */
		message: string
	} = $props()

	let draft = $derived(view.draft)
	let rows = $derived(draft ? draftRows(draft, view.collapsed) : [])
	let changes = $derived(draft ? changeCount(draft) : 0)
	let deleting = $derived(draft?.deleted ?? [])
	let feedByLink = $derived(new Map(feeds.map((feed) => [feed.rssLink, feed])))

	/** A menu item that edits in place keeps focus off the trigger when the menu closes. */
	let editingFromMenu = false
	const startEdit = (run: () => void) => () => {
		editingFromMenu = true
		run()
	}
	let dragging = $state<DropRow | null>(null)
	let hover = $state<{ key: string; zone: DropZone } | null>(null)

	const rowKey = (row: DraftRow) =>
		row.type === 'topic' ? `topic:${row.id}` : `feed:${row.rssLink}`
	const itemOf = (row: DraftRow): MoveItem =>
		row.type === 'topic'
			? { type: 'topic', id: row.id }
			: { type: 'subscription', rssLink: row.rssLink }
	const tagLabel = {
		new: m.topics.tagNew,
		renamed: m.topics.tagRenamed,
		moved: m.topics.tagMoved,
	}

	function drop(row: DraftRow | null, event: DragEvent) {
		event.preventDefault()
		event.stopPropagation()
		const dragged = dragging
		const zone = hover?.zone ?? 'after'
		dragging = null
		hover = null
		if (!dragged || !draft) return
		const item: MoveItem =
			dragged.type === 'topic'
				? { type: 'topic', id: dragged.id }
				: { type: 'subscription', rssLink: dragged.rssLink }
		if (!row) {
			if (dragged.parentId !== null) actions.move(item, { parentId: null })
			return
		}
		const destination: TopicDestination | null = dropDestination(
			{ topics: draft.topics.map((topic) => ({ ...topic, position: 0 })) },
			dragged,
			dropRow(row),
			zone,
		)
		if (destination) actions.move(item, destination)
	}

	const dragHandlers = (row: DraftRow) => ({
		draggable: !saving && view.editing === null,
		ondragstart: (event: DragEvent) => {
			dragging = dropRow(row)
			event.dataTransfer?.setData('text/plain', rowKey(row))
			if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
		},
		ondragover: (event: DragEvent) => {
			if (!dragging) return
			event.preventDefault()
			event.stopPropagation()
			const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
			hover = {
				key: rowKey(row),
				zone: dropZone(row.type, event.clientY - box.top, box.height),
			}
		},
		ondrop: (event: DragEvent) => drop(row, event),
		ondragend: () => {
			dragging = null
			hover = null
		},
	})

	function creatingAfter(): number | null {
		const editing = view.editing
		if (editing?.mode !== 'create') return null
		if (editing.parentId === null) return -1
		const index = rows.findIndex(
			(row) => row.type === 'topic' && row.id === editing.parentId,
		)
		return index === -1 ? -1 : index
	}
	let createAt = $derived(creatingAfter())
</script>

{#snippet newTopicRow(depth: number)}
	<li
		role="none"
		class="tree-indent flex min-h-11 items-center gap-2 rounded-lg bg-hover px-2"
		style:--depth={depth}
	>
		<FolderIcon size={18} class="shrink-0 text-muted" aria-hidden="true" />
		<TopicNameField
			label={m.topics.newTopicName}
			onSubmit={actions.submitName}
			onCancel={actions.cancelEdit}
		/>
	</li>
{/snippet}

{#snippet row(entry: DraftRow)}
	{@const key = rowKey(entry)}
	{@const feed =
		entry.type === 'subscription' ? feedByLink.get(entry.rssLink) : undefined}
	{@const name =
		entry.type === 'topic'
			? entry.name
			: sourceTitle(feed?.feedTitle, entry.rssLink)}
	{@const into = hover?.key === key && hover.zone === 'into'}
	{@const selected = entry.type === 'topic' && view.selected === entry.id}
	{@const renaming =
		entry.type === 'topic' &&
		view.editing?.mode === 'rename' &&
		view.editing.id === entry.id}
	{@const expanded = entry.type === 'topic' && !view.collapsed.has(entry.id)}
	<li
		role="treeitem"
		aria-level={entry.depth + 1}
		aria-selected={selected}
		aria-expanded={entry.type === 'topic' && entry.hasChildren
			? expanded
			: undefined}
		class={[
			'tree-indent relative flex min-h-11 items-center gap-1.5 rounded-lg pr-1 transition-colors duration-(--duration-control) ease-control',
			into
				? 'bg-accent-soft/65 ring-2 ring-accent ring-inset'
				: selected
					? 'bg-accent-soft/65'
					: 'hover:bg-hover',
		]}
		style:--depth={entry.depth}
		data-structure-row={name}
		{...dragHandlers(entry)}
	>
		{#if hover?.key === key && hover.zone !== 'into'}
			<span
				class={[
					'pointer-events-none absolute inset-x-1 z-20 h-0.5 rounded-full bg-accent',
					hover.zone === 'before' ? '-top-0.5' : '-bottom-0.5',
				]}
				aria-hidden="true"
			>
				<span
					class="absolute -top-1 -left-1 size-2.5 rounded-full border-2 border-accent bg-reader"
				></span>
			</span>
		{/if}
		<DotsSixVerticalIcon
			size={16}
			class="shrink-0 text-faint"
			aria-hidden="true"
		/>
		{#if entry.type === 'topic'}
			<button
				type="button"
				class="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
				aria-label={expanded ? m.topics.collapse(name) : m.topics.expand(name)}
				tabindex={entry.hasChildren ? 0 : -1}
				disabled={!entry.hasChildren}
				onclick={() => actions.toggle(entry.id)}
			>
				{#if expanded}<CaretDownIcon
						size={14}
						aria-hidden="true"
					/>{:else}<CaretRightIcon size={14} aria-hidden="true" />{/if}
			</button>
			{#if expanded}<FolderOpenIcon
					size={18}
					class="shrink-0 text-muted"
					aria-hidden="true"
				/>{:else}<FolderIcon
					size={18}
					class="shrink-0 text-muted"
					aria-hidden="true"
				/>{/if}
		{:else}
			<SourceArtwork imageUrl={feed?.imageUrl} kind={feed?.kind} size="xs" />
		{/if}
		{#if renaming}
			<TopicNameField
				value={name}
				label={m.topics.topicName}
				onSubmit={actions.submitName}
				onCancel={actions.cancelEdit}
			/>
		{:else}
			<span
				class={[
					'min-w-0 flex-1 truncate text-sm',
					entry.type === 'topic'
						? 'font-bold text-ink'
						: 'font-semibold text-ink',
				]}
			>
				{name}
			</span>
			{#if entry.tag}
				<span class="shrink-0 text-xs font-semibold text-accent" data-draft-tag>
					{tagLabel[entry.tag]}
				</span>
			{/if}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					class={iconButtonClass}
					aria-label={entry.type === 'topic'
						? m.topics.actionsFor(name)
						: m.subscriptionActionsFor(name)}
					disabled={saving}
				>
					<DotsThreeIcon size={22} aria-hidden="true" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						side="bottom"
						align="end"
						sideOffset={6}
						class={menuClass}
						onCloseAutoFocus={(event) => {
							if (editingFromMenu) event.preventDefault()
							editingFromMenu = false
						}}
					>
						{#if entry.type === 'topic'}
							<DropdownMenu.Item
								class={menuItemClass}
								onSelect={startEdit(() => actions.startCreate(entry.id))}
							>
								<FolderPlusIcon size={18} aria-hidden="true" />
								{m.topics.newTopicInside}
							</DropdownMenu.Item>
							<DropdownMenu.Item
								class={menuItemClass}
								onSelect={startEdit(() => actions.startRename(entry.id))}
							>
								<PencilSimpleIcon size={18} aria-hidden="true" />
								{m.topics.rename}
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Item
							class={menuItemClass}
							disabled={entry.index === 0}
							onSelect={() =>
								actions.move(itemOf(entry), {
									parentId: entry.parentId,
									index: entry.index - 1,
								})}
						>
							<ArrowUpIcon size={18} aria-hidden="true" />
							{m.topics.moveUp}
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class={menuItemClass}
							disabled={entry.index >= entry.siblings - 1}
							onSelect={() =>
								actions.move(itemOf(entry), {
									parentId: entry.parentId,
									index: entry.index + 1,
								})}
						>
							<ArrowDownIcon size={18} aria-hidden="true" />
							{m.topics.moveDown}
						</DropdownMenu.Item>
						<MoveToMenu
							targets={draft ? draftMoveTargets(draft, entry) : []}
							rootLabel={entry.type === 'topic'
								? m.topics.topLevel
								: m.topics.noTopic}
							onMove={(parentId) => actions.move(itemOf(entry), { parentId })}
						/>
						{#if entry.type === 'topic'}
							<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
							<DropdownMenu.Item
								class={dangerMenuItemClass}
								onSelect={() => actions.remove(entry.id)}
							>
								<TrashIcon size={18} aria-hidden="true" />
								{m.topics.delete}
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		{/if}
	</li>
{/snippet}

<Dialog.Root
	open={draft !== null}
	onOpenChange={(open) => {
		if (!open) actions.requestClose()
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay
			class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
		/>
		<Dialog.Content
			class="modal-panel fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[2rem] border border-line/70 bg-canvas p-1.5 shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none"
			data-structure-dialog
		>
			<div
				class="flex min-h-0 flex-1 flex-col rounded-[calc(2rem-0.375rem)] bg-reader p-5 sm:p-7"
			>
				<div class="flex items-start justify-between gap-4">
					<div>
						<Dialog.Title
							level={2}
							class="text-2xl font-bold leading-tight text-ink"
						>
							{m.topics.structureTitle}
						</Dialog.Title>
						<Dialog.Description class="mt-2 text-base text-muted">
							{m.topics.structureDescription}
						</Dialog.Description>
					</div>
					<button
						type="button"
						class={iconButtonClass}
						aria-label={m.topics.closeStructure}
						onclick={actions.requestClose}
					>
						<XIcon size={20} weight="regular" aria-hidden="true" />
					</button>
				</div>
				<div class="mt-4">
					<button
						type="button"
						class="{quietButtonClass} min-h-10 px-4 text-sm"
						disabled={saving}
						onclick={() => actions.startCreate(null)}
					>
						<FolderPlusIcon size={17} aria-hidden="true" />
						{m.topics.newTopic}
					</button>
				</div>
				<div
					class="mt-4 min-h-0 flex-1 overflow-y-auto rounded-2xl border border-line/70 bg-canvas p-1.5"
				>
					{#if rows.length === 0 && createAt === null}
						<p class="px-3 py-6 text-center text-sm text-muted">
							{m.topics.emptyStructure}
						</p>
					{:else}
						<ul
							role="tree"
							aria-label={m.topics.structureTree}
							class="grid min-h-full content-start gap-0.5"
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
							{#each rows as entry, index (rowKey(entry))}
								{@render row(entry)}
								{#if createAt === index && entry.type === 'topic'}
									{@render newTopicRow(entry.depth + 1)}
								{/if}
							{/each}
						</ul>
					{/if}
				</div>
				{#if deleting.length > 0}
					<section class="mt-4" aria-labelledby="structure-deleted">
						<h3
							id="structure-deleted"
							class="text-xs font-semibold tracking-widest text-muted uppercase"
						>
							{m.topics.toBeDeleted}
						</h3>
						<ul class="mt-2 grid gap-1">
							{#each deleting as entry (entry.topic.id)}
								<li
									class="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-sunken/45 px-3"
									data-deleted-topic={entry.topic.name}
								>
									<span
										class="min-w-0 truncate text-sm text-muted line-through"
									>
										{entry.topic.name}
									</span>
									<button
										type="button"
										class={textButtonClass}
										aria-label={m.topics.restoreTopic(entry.topic.name)}
										onclick={() => actions.restore(entry.topic.id)}
									>
										{m.topics.restore}
									</button>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if message}
					<p class="mt-3 text-sm text-accent" role="alert">{message}</p>
				{/if}
				<div
					class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4"
				>
					<p class="text-sm text-muted" role="status">
						{changes > 0
							? m.topics.unsavedChanges(changes)
							: m.topics.noChanges}
					</p>
					<div class="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto">
						<button
							type="button"
							class={quietButtonClass}
							onclick={actions.requestClose}
						>
							{m.topics.cancel}
						</button>
						<button
							type="button"
							class={deleting.length > 0
								? dangerButtonClass
								: primaryButtonClass}
							disabled={changes === 0 || saving}
							onclick={actions.requestSave}
						>
							{#if deleting.length > 0}<TrashIcon
									size={17}
									aria-hidden="true"
								/>{/if}
							{saving ? m.topics.saving : m.topics.save}
						</button>
					</div>
				</div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<ConfirmDialog
	open={view.confirm === 'discard'}
	onOpenChange={(open) => {
		if (!open) actions.keepEditing()
	}}
	title={m.topics.discardTitle}
	description={m.topics.discardDescription}
	onSubmit={actions.discard}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.topics.keepEditing}
		</Dialog.Close>
		<button type="submit" class={primaryButtonClass}>
			{m.topics.discardChanges}
		</button>
	</div>
</ConfirmDialog>

<ConfirmDialog
	open={view.confirm === 'delete'}
	onOpenChange={(open) => {
		if (!open) actions.keepEditing()
	}}
	title={m.topics.deleteOnSaveTitle(deleting.length)}
	description={m.topics.deleteOnSaveDescription(
		deleting.map((entry) => entry.topic.name),
	)}
	onSubmit={actions.confirmSave}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.topics.keepEditing}
		</Dialog.Close>
		<button type="submit" class={dangerButtonClass}>
			<span>{m.topics.deleteAndSave}</span>
			<TrashIcon size={17} weight="regular" aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
