<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import {
		ArrowLeftIcon,
		ArrowSquareOutIcon,
		HeartIcon,
		ClockIcon,
		CheckCircleIcon,
		KeyboardIcon,
		LinkSimpleIcon,
		ShareNetworkIcon,
		SpeakerSlashIcon,
	} from 'phosphor-svelte'
	import type { OpenedPost, SourceKind } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import PostActions from '#lib/components/post-actions.svelte'
	import Tip from '#lib/components/tip.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import MediaPlayer from '#lib/components/media-player.svelte'
	import { bindingText } from '#lib/shortcuts/keys.ts'
	import { shortcutBindings } from '#lib/shortcuts/bindings.ts'
	import type { MediaPlayerEvents } from '#lib/components/media-player.svelte'
	import { SEEK_SECONDS } from '#lib/reader/playback.ts'
	import { articleHtml } from '#lib/reader/html.ts'
	import { postMedia } from '#lib/reader/media.ts'
	import { mutedText } from '#lib/muting/text.ts'
	import { postLinks } from '#lib/reader/post-link.ts'
	import { iconButtonClass, textButtonClass } from '#lib/reader/styles.ts'
	import { isPlainClick } from '#lib/navigation/plain-click.ts'
	import {
		formatWhen,
		postLength,
		httpLink,
		kindLabel,
		plainSnippet,
		postSnippet,
	} from '#lib/reader/text.ts'

	let {
		post,
		sourceName,
		sourceKind,
		backHref,
		backLabel = m.backToPosts,
		onBack,
		busy,
		onToggle,
		onCollection,
		onSubscribe,
		onMute,
		onUnmute,
		playerStart = 0,
		playerKeys = false,
		onPlayerReport,
		onPlayerControls,
	}: {
		post: OpenedPost
		sourceName: string
		sourceKind: SourceKind | undefined
		backHref: string
		/** Where Back leads, when not to a Post list. */
		backLabel?: string
		/** Takes over a plain click on Back, whose link still opens elsewhere. */
		onBack?: () => void
		busy: boolean
		onSubscribe: () => void
		/** Opens the Mute rule form for the Post's Subscription. */
		onMute: () => void
		onUnmute: () => void
		onCollection: (collection: 'favorite' | 'later') => void
		onToggle: () => void
		/** Where the player continues, in seconds. */
		playerStart?: number
		/** The player's API answered, so its keys work: show them. */
		playerKeys?: boolean
		onPlayerReport?: MediaPlayerEvents['onReport']
		onPlayerControls?: MediaPlayerEvents['onControls']
	} = $props()

	let title = $derived(post.title?.trim() || m.untitledPost)
	let html = $derived(articleHtml(post.content))
	let snippet = $derived(postSnippet(post) || plainSnippet(post.content))
	let original = $derived(httpLink(post.link))
	let playable = $derived(postMedia(post) !== null)
	let length = $derived(postLength(post))
	let when = $derived(formatWhen(post.pubDate))
</script>

{#snippet sourceLine(spacing: string)}
	<p
		class="{spacing} flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted"
	>
		<span
			class="inline-flex min-h-8 items-center gap-2 rounded-full bg-sunken px-3 font-semibold text-ink"
		>
			<KindIcon kind={sourceKind} size={16} />
			<span class="sr-only">{kindLabel(sourceKind)}</span>
			{#if post.sourceUnavailable}<span class="text-muted">
					{post.sourceUnavailable}
				</span>{/if}
			{#if post.subscribed === false && post.canSubscribe}<Tip
					content={m.unfollowedSourceDescription}
					describe
				>
					{#snippet trigger({ props })}<button
							{...props}
							class="text-muted"
							onclick={onSubscribe}
						>
							{sourceName}
							· {m.subscribe}
						</button>{/snippet}
				</Tip>{:else if post.subscribed === false}<Tip
					content={m.youNoLongerFollowThisSource}
					describe
					focusable
				>
					{#snippet trigger({ props })}<span {...props} class="text-muted">
							{sourceName}
						</span>{/snippet}
				</Tip>{:else}<span>{sourceName}</span>{/if}
		</span>
		{#if when}
			<time class="px-1" datetime={post.pubDate}>{when}</time>
		{/if}
		{#if length}<span class="px-1" data-length>{length}</span>{/if}
		{#if post.muted}
			<span class="inline-flex min-w-0 items-center gap-1.5 px-1" data-muted>
				<SpeakerSlashIcon size={16} class="shrink-0" aria-hidden="true" />
				{mutedText(post.muted)}
				<button
					type="button"
					class={textButtonClass}
					disabled={busy}
					onclick={onUnmute}
				>
					{m.muting.unmute}
				</button>
			</span>
		{/if}
	</p>
{/snippet}

<!-- Focusable, so a click in the reader gives it the focus that Space plays and pauses with. -->
<article
	class="@container motion-rise h-full overflow-y-auto px-4 py-4 outline-none sm:px-6 md:px-8 2xl:px-12"
	tabindex="-1"
	data-reader
>
	<!-- One centred reading column, so a wide Post pane has no empty band on one side. -->
	<div class="mx-auto max-w-3xl @7xl:max-w-4xl">
		<header class="flex items-start gap-3">
			<Tip content={backLabel} side="bottom" shortcut="post.close">
				{#snippet trigger({ props })}<a
						{...props}
						href={backHref}
						class="{iconButtonClass} shrink-0"
						aria-label={backLabel}
						onclick={(event) => {
							if (!onBack || !isPlainClick(event)) return
							event.preventDefault()
							onBack()
						}}
					>
						<ArrowLeftIcon size={20} aria-hidden="true" />
					</a>{/snippet}
			</Tip>
			{#if post.short}
				<!-- A short Post's title only repeats its text, so its Source takes the headline's place. -->
				<h1 class="sr-only">{title}</h1>
				{@render sourceLine('min-w-0 flex-1 self-center')}
			{:else}
				<h1
					class="min-w-0 flex-1 text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl"
				>
					{title}
				</h1>
			{/if}
			<div class="hidden shrink-0 items-center gap-1 @xl:flex">
				<Tip
					content={post.favoriteAt ? m.removeFromFavorites : m.addToFavorites}
					side="bottom"
					shortcut="post.favorite"
				>
					{#snippet trigger({ props })}<button
							{...props}
							class="{iconButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
							aria-label={post.favoriteAt ? m.favorited : m.favorite}
							aria-pressed={!!post.favoriteAt}
							disabled={busy}
							onclick={() => onCollection('favorite')}
						>
							<HeartIcon
								size={19}
								weight={post.favoriteAt ? 'fill' : 'regular'}
								aria-hidden="true"
							/>
						</button>{/snippet}
				</Tip>
				<Tip
					content={post.laterAt ? m.removeFromLater : m.saveForLater}
					side="bottom"
					shortcut="post.later"
				>
					{#snippet trigger({ props })}<button
							{...props}
							class="{iconButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
							aria-label={post.laterAt ? m.savedForLater : m.later}
							aria-pressed={!!post.laterAt}
							disabled={busy}
							onclick={() => onCollection('later')}
						>
							<ClockIcon
								size={19}
								weight={post.laterAt ? 'fill' : 'regular'}
								aria-hidden="true"
							/>
						</button>{/snippet}
				</Tip>
				<Tip
					content={post.read ? m.markUnread : m.markRead}
					side="bottom"
					shortcut="post.toggleRead"
				>
					{#snippet trigger({ props })}<button
							{...props}
							type="button"
							class={iconButtonClass}
							aria-label={post.read ? m.markUnread : m.markRead}
							disabled={busy}
							onclick={onToggle}
						>
							<CheckCircleIcon
								size={20}
								weight={post.read ? 'fill' : 'regular'}
								aria-hidden="true"
							/>
						</button>{/snippet}
				</Tip>
				{#if post.subscribed}
					<Tip content={m.muting.likeThis} side="bottom">
						{#snippet trigger({ props })}<button
								{...props}
								type="button"
								class={iconButtonClass}
								aria-label={m.muting.likeThis}
								onclick={onMute}
							>
								<SpeakerSlashIcon size={19} aria-hidden="true" />
							</button>{/snippet}
					</Tip>
				{/if}
				{#if original}
					<Tip
						content={m.openOriginal}
						side="bottom"
						shortcut="post.openOriginal"
					>
						{#snippet trigger({ props })}<a
								{...props}
								class={iconButtonClass}
								aria-label={m.openOriginal}
								href={original}
								target="_blank"
								rel="noreferrer"
							>
								<ArrowSquareOutIcon size={19} aria-hidden="true" />
							</a>{/snippet}
					</Tip>
					<Tip content={m.copyLink} side="bottom" shortcut="post.copyLink">
						{#snippet trigger({ props })}<button
								{...props}
								type="button"
								class={iconButtonClass}
								aria-label={m.copyLink}
								onclick={() => void postLinks.copy(original)}
							>
								<LinkSimpleIcon size={19} aria-hidden="true" />
							</button>{/snippet}
					</Tip>
					{#if postLinks.canShare({ title, link: post.link })}
						<Tip content={m.share} side="bottom">
							{#snippet trigger({ props })}<button
									{...props}
									type="button"
									class={iconButtonClass}
									aria-label={m.share}
									onclick={() =>
										void postLinks.share({ title, link: post.link })}
								>
									<ShareNetworkIcon size={19} aria-hidden="true" />
								</button>{/snippet}
						</Tip>
					{/if}
				{/if}
			</div>
			<div class="shrink-0 @xl:hidden">
				<PostActions
					{title}
					read={post.read}
					favorite={!!post.favoriteAt}
					later={!!post.laterAt}
					{busy}
					{onToggle}
					{onCollection}
					link={post.link}
					showOriginal
					muted={!!post.muted}
					onMute={post.subscribed ? onMute : undefined}
					{onUnmute}
				/>
			</div>
		</header>
		{#if !post.short}{@render sourceLine('mt-3')}{/if}

		{#if playable}
			<div class="mt-5 w-full max-w-[38rem]">
				{#key post.postId}
					<MediaPlayer
						postId={post.postId}
						link={post.link}
						audioUrl={post.audioUrl}
						length={post.playback?.duration ?? post.lengthSeconds}
						{title}
						start={playerStart}
						onReport={onPlayerReport}
						onControls={onPlayerControls}
					/>
				{/key}
				{#if playerKeys}
					<!-- The player's keys behind a keyboard icon (DESIGN.md → Tooltips). -->
					<div
						class="mt-1 hidden justify-end pointer-fine:flex"
						data-player-keys
					>
						<Tip
							content={m.playerKeysTip(
								bindingText($shortcutBindings['playback.toggle']),
								bindingText($shortcutBindings['playback.back']),
								bindingText($shortcutBindings['playback.forward']),
								SEEK_SECONDS,
							)}
							describe
							focusable
						>
							{#snippet trigger({ props })}<span
									{...props}
									role="img"
									aria-label={m.playerKeys}
									class="inline-grid size-8 place-items-center rounded-lg text-faint hover:bg-hover hover:text-muted"
								>
									<KeyboardIcon size={18} aria-hidden="true" />
								</span>{/snippet}
						</Tip>
					</div>
				{/if}
			</div>
		{/if}

		{#if html}
			<!-- articleHtml sanitizes feed markup before it is rendered. -->
			<div
				class="prose mt-5 max-w-[75ch] prose-headings:font-sans @7xl:prose-lg"
			>
				{@html html}
			</div>
		{:else if snippet}
			<div class="prose mt-5 max-w-[75ch]"><p>{snippet}</p></div>
		{:else if !playable}
			<EmptyState
				title={m.noWrittenContent}
				description={original
					? m.noWrittenContentRecovery
					: m.thisSourceDidNotProvideWrittenContent}
			/>
		{/if}
	</div>
</article>
