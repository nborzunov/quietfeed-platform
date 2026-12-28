<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { DropdownMenu } from 'bits-ui'
	import Tip from '#lib/components/tip.svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import {
		CheckCircleIcon,
		CircleIcon,
		ClockIcon,
		DotsThreeIcon,
		HeartIcon,
		ArrowSquareOutIcon,
		LinkSimpleIcon,
		ShareNetworkIcon,
		SpeakerHighIcon,
		SpeakerSlashIcon,
	} from 'phosphor-svelte'
	import {
		iconButtonClass,
		menuClass,
		menuItemClass,
	} from '#lib/reader/styles.ts'
	import { postLinks } from '#lib/reader/post-link.ts'
	import { httpLink } from '#lib/reader/text.ts'

	let {
		title,
		read,
		favorite,
		later,
		busy,
		onToggle,
		onCollection,
		link,
		showOriginal = false,
		muted = false,
		onMute,
		onUnmute,
	}: {
		title: string
		read: boolean
		favorite: boolean
		later: boolean
		/** The Post's address on its own site: what Copy link and Share pass on. */
		link: string
		/** Adds Open original, for an open Post without room for its button. */
		showOriginal?: boolean
		busy: boolean
		muted?: boolean
		/** Adds Mute posts like this…, which opens the rule form. */
		onMute?: () => void
		/** Adds Unmute to a muted Post. */
		onUnmute?: () => void
		onToggle: () => void
		onCollection: (collection: 'favorite' | 'later') => void
	} = $props()
	let original = $derived(httpLink(link))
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
				<span class="flex-1">{read ? m.markUnread : m.markRead}</span>
				<KeyHint action="post.toggleRead" variant="surface" />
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
				<span class="flex-1">
					{favorite ? m.removeFromFavorites : m.addToFavorites}
				</span>
				<KeyHint action="post.favorite" variant="surface" />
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
				<span class="flex-1">{later ? m.removeFromLater : m.saveForLater}</span>
				<KeyHint action="post.later" variant="surface" />
			</DropdownMenu.CheckboxItem>
			{#if (muted && onUnmute) || onMute}
				<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
				{#if muted && onUnmute}
					<DropdownMenu.Item
						class={menuItemClass}
						onSelect={onUnmute}
						disabled={busy}
					>
						<SpeakerHighIcon size={19} aria-hidden="true" />
						{m.muting.unmute}
					</DropdownMenu.Item>
				{/if}
				{#if onMute}
					<DropdownMenu.Item class={menuItemClass} onSelect={onMute}>
						<SpeakerSlashIcon size={19} aria-hidden="true" />
						{m.muting.likeThis}
					</DropdownMenu.Item>
				{/if}
			{/if}
			{#if original}
				<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
				{#if showOriginal}<DropdownMenu.Item>
						{#snippet child({ props })}<a
								{...props}
								class={menuItemClass}
								href={original}
								target="_blank"
								rel="noopener noreferrer"
							>
								<ArrowSquareOutIcon size={19} aria-hidden="true" /><span
									class="flex-1"
								>
									{m.openOriginal}
								</span><KeyHint action="post.openOriginal" variant="surface" />
							</a>{/snippet}
					</DropdownMenu.Item>{/if}
				<DropdownMenu.Item
					class={menuItemClass}
					onSelect={() => void postLinks.copy(original)}
				>
					<LinkSimpleIcon size={19} aria-hidden="true" />
					<span class="flex-1">{m.copyLink}</span>
					<KeyHint action="post.copyLink" variant="surface" />
				</DropdownMenu.Item>
				{#if postLinks.canShare({ title, link })}<DropdownMenu.Item
						class={menuItemClass}
						onSelect={() => void postLinks.share({ title, link })}
					>
						<ShareNetworkIcon size={19} aria-hidden="true" />
						<span class="flex-1">{m.share}</span>
					</DropdownMenu.Item>{/if}
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
