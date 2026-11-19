<script lang="ts">
	import { DropdownMenu } from 'bits-ui'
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
	<DropdownMenu.Trigger
		class={iconButtonClass}
		aria-label="Post options: {title}"
		disabled={busy}
	>
		<DotsThreeIcon size={24} aria-hidden="true" />
	</DropdownMenu.Trigger>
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
				Mark {read ? 'unread' : 'read'}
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
				{favorite ? 'Remove from Favorites' : 'Add to Favorites'}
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
				{later ? 'Remove from Later' : 'Save for Later'}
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
							<ArrowSquareOutIcon size={19} aria-hidden="true" />Open original
						</a>{/snippet}
				</DropdownMenu.Item>{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
