<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { DropdownMenu } from 'bits-ui'
	import {
		DotsThreeIcon,
		FolderPlusIcon,
		PencilSimpleIcon,
		TrashIcon,
		TreeStructureIcon,
	} from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import MoveToMenu from './move-to-menu.svelte'
	import {
		dangerMenuItemClass,
		iconButtonClass,
		menuClass,
		menuItemClass,
	} from '#lib/reader/styles.ts'
	import type { MoveTarget } from '#lib/topics/tree.ts'

	/**
	 * A Topic row's menu in the Subscriptions column: New Topic inside, Rename,
	 * Move to…, Edit structure… and Delete Topic (which opens its confirmation).
	 */
	let {
		name,
		targets,
		disabled,
		onNewTopic,
		onRename,
		onMove,
		onEditStructure,
		onDelete,
	}: {
		name: string
		targets: MoveTarget[]
		disabled: boolean
		onNewTopic: () => void
		onRename: () => void
		onMove: (parentId: string | null) => void
		onEditStructure: () => void
		onDelete: () => void
	} = $props()

	/** An item that starts an in-place edit keeps focus off the trigger when the menu closes. */
	let editing = false
	const startEdit = (run: () => void) => () => {
		editing = true
		run()
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class={iconButtonClass}
		aria-label={m.topics.actionsFor(name)}
		{disabled}
	>
		<DotsThreeIcon size={24} weight="regular" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			side="bottom"
			align="end"
			sideOffset={6}
			class={menuClass}
			onCloseAutoFocus={(event) => {
				if (editing) event.preventDefault()
				editing = false
			}}
		>
			<DropdownMenu.Item class={menuItemClass} onSelect={startEdit(onNewTopic)}>
				<FolderPlusIcon size={18} aria-hidden="true" />
				{m.topics.newTopicInside}
			</DropdownMenu.Item>
			<DropdownMenu.Item class={menuItemClass} onSelect={startEdit(onRename)}>
				<PencilSimpleIcon size={18} aria-hidden="true" />
				{m.topics.rename}
			</DropdownMenu.Item>
			<MoveToMenu {targets} rootLabel={m.topics.topLevel} {onMove} />
			<DropdownMenu.Item class={menuItemClass} onSelect={onEditStructure}>
				<TreeStructureIcon size={18} aria-hidden="true" />
				<span class="flex-1">{m.topics.editStructure}</span>
				<KeyHint action="topics.organize" variant="surface" />
			</DropdownMenu.Item>
			<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
			<DropdownMenu.Item class={dangerMenuItemClass} onSelect={onDelete}>
				<TrashIcon size={18} aria-hidden="true" />
				{m.topics.deleteTopic}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
