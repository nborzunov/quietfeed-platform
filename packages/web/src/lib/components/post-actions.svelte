<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { DropdownMenu } from 'bits-ui'
	import Tip from '#lib/components/tip.svelte'
	import {
		CheckCircleIcon,
		CircleIcon,
		ClockIcon,
		DotsThreeIcon,
		HeartIcon,
		ArrowSquareOutIcon,
	} from 'phosphor-svelte'
	import {
		iconButtonClass,
		menuClass,
		menuItemClass,
	} from '#lib/reader/styles.ts'

	let {
		title,
		read,
		favorite,
		later,
		busy,
		onToggle,
		onCollection,
		original,
	}: {
		title: string
		read: boolean
		favorite: boolean
		later: boolean
		original?: string
		busy: boolean
		onToggle: () => void
		onCollection: (collection: 'favorite' | 'later') => void
	} = $props()
</script>

<DropdownMenu.Root>
	<Tip content={m.postActions}>
		{#snippet trigger({ props })}<DropdownMenu.Trigger
				{...props}
				class={iconButtonClass}
				aria-label={m.postOptions(title)}
				disabled={busy}
			>
				<DotsThreeIcon size={24} aria-hidden="true" />
			</DropdownMenu.Trigger>{/snippet}
	</Tip>
	<DropdownMenu.Portal>
		<DropdownMenu.Content class={menuClass} align="end" sideOffset={6}>
			<DropdownMenu.Item
				class={menuItemClass}
				onSelect={onToggle}
				disabled={busy}
			>
				{#if read}<CircleIcon
						size={19}
						aria-hidden="true"
					/>{:else}<CheckCircleIcon size={19} aria-hidden="true" />{/if}
				{read ? m.markUnread : m.markRead}
			</DropdownMenu.Item>
			<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
			<DropdownMenu.CheckboxItem
				class={menuItemClass}
				checked={favorite}
				onCheckedChange={() => onCollection('favorite')}
				disabled={busy}
			>
				<HeartIcon
					size={19}
					weight={favorite ? 'fill' : 'regular'}
					class={favorite ? 'text-accent' : ''}
					aria-hidden="true"
				/>
				{favorite ? m.removeFromFavorites : m.addToFavorites}
			</DropdownMenu.CheckboxItem>
			<DropdownMenu.CheckboxItem
				class={menuItemClass}
				checked={later}
				onCheckedChange={() => onCollection('later')}
				disabled={busy}
			>
				<ClockIcon
					size={19}
					weight={later ? 'fill' : 'regular'}
					class={later ? 'text-accent' : ''}
					aria-hidden="true"
				/>
				{later ? m.removeFromLater : m.saveForLater}
			</DropdownMenu.CheckboxItem>
			{#if original}<DropdownMenu.Separator
					class="my-1 h-px bg-line/70"
				/><DropdownMenu.Item>
					{#snippet child({ props })}<a
							{...props}
							class={menuItemClass}
							href={original}
							target="_blank"
							rel="noopener noreferrer"
						>
							<ArrowSquareOutIcon
								size={19}
								aria-hidden="true"
							/>{m.openOriginal}
						</a>{/snippet}
				</DropdownMenu.Item>{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
