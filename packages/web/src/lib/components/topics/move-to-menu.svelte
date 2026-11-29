<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { DropdownMenu } from 'bits-ui'
	import { MediaQuery } from 'svelte/reactivity'
	import {
		ArrowsOutCardinalIcon,
		CaretRightIcon,
		CheckIcon,
		FolderPlusIcon,
	} from 'phosphor-svelte'
	import { menuClass, menuItemClass } from '#lib/reader/styles.ts'
	import type { MoveTarget } from '#lib/topics/tree.ts'

	/**
	 * "Move to…" inside a row menu: a submenu of radio items with the root
	 * first ("No Topic" for a Subscription, "Top level" for a Topic), the
	 * Topics indented by level, the current place checked, then "New Topic…"
	 * when the caller offers it.
	 */
	let {
		targets,
		rootLabel,
		disabled = false,
		onMove,
		onNewTopic,
	}: {
		targets: MoveTarget[]
		rootLabel: string
		disabled?: boolean
		onMove: (parentId: string | null) => void
		onNewTopic?: () => void
	} = $props()

	let current = $derived(
		targets.find((target) => target.current)?.parentId ?? null,
	)
	const ROOT = '\u0000root'
	const narrow = new MediaQuery('(max-width: 30rem)')
</script>

<DropdownMenu.Sub>
	<DropdownMenu.SubTrigger class="{menuItemClass} justify-between" {disabled}>
		<span class="flex items-center gap-3">
			<ArrowsOutCardinalIcon size={18} aria-hidden="true" />
			{m.topics.moveTo}
		</span>
		<CaretRightIcon size={14} class="text-muted" aria-hidden="true" />
	</DropdownMenu.SubTrigger>
	<DropdownMenu.SubContent
		class="{menuClass} max-h-80 overflow-y-auto"
		side={narrow.current ? 'bottom' : 'right'}
		sticky="always"
		sideOffset={6}
	>
		<DropdownMenu.RadioGroup
			value={current ?? ROOT}
			onValueChange={(value) => {
				const parentId = value === ROOT ? null : value
				if (parentId !== current) onMove(parentId)
			}}
		>
			{#each targets as target (target.parentId ?? ROOT)}
				<DropdownMenu.RadioItem
					value={target.parentId ?? ROOT}
					class="{menuItemClass} justify-between"
					data-move-target={target.name ?? rootLabel}
				>
					<span
						class="tree-indent-inside min-w-0 truncate"
						style:--depth={target.depth}
					>
						{target.name ?? rootLabel}
					</span>
					<span class="size-4 shrink-0 text-accent">
						{#if target.current}<CheckIcon size={16} aria-hidden="true" />{/if}
					</span>
				</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
		{#if onNewTopic}
			<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
			<DropdownMenu.Item class={menuItemClass} onSelect={onNewTopic}>
				<FolderPlusIcon size={18} aria-hidden="true" />
				{m.topics.newTopicEllipsis}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.SubContent>
</DropdownMenu.Sub>
