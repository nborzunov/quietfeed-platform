<script lang="ts" module>
	import type { PlayerControls, PlayerReport } from '#lib/reader/playback.ts'

	/** What the player tells its container, always naming the Post it plays. */
	export type MediaPlayerEvents = {
		onReport: (report: PlayerReport, postId: string) => void
		/** The provider's API answered; returns the function that lets it go. */
		onControls: (controls: PlayerControls, postId: string) => () => void
	}
</script>

<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { untrack } from 'svelte'
	import type { Attachment } from 'svelte/attachments'

	import EpisodePlayer from '#lib/components/episode-player.svelte'
	import { postMedia } from '#lib/reader/media.ts'
	import {
		connectSpotify,
		connectYouTube,
		youtubeEmbedSrc,
		type PlayerEvents,
	} from '#lib/reader/players.ts'
	import {
		connectSoundCloud,
		soundcloudEmbedSrc,
	} from '#lib/reader/players-soundcloud.ts'
	import { connectTwitch, twitchEmbedSrc } from '#lib/reader/players-twitch.ts'
	import { connectVimeo, vimeoEmbedSrc } from '#lib/reader/players-vimeo.ts'
	import { speed } from '#lib/reader/speed.svelte.ts'
	import { httpLink } from '#lib/reader/text.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'

	/**
	 * The embedded player of the Post's provider. With the provider's API it
	 * reports the position and takes the player keys; without it (blocked
	 * scripts, or Bandcamp, which has none) the plain embed plays. Key it by
	 * Post: the Post, `start`
	 * and the events are read once, so a saved position never reloads the embed
	 * and a report never reaches the next Post.
	 */
	let {
		postId,
		link,
		title,
		audioUrl,
		length,
		start = 0,
		onReport = () => {},
		onControls = () => () => {},
	}: {
		postId: string
		link: string
		title: string
		/** An RSS podcast's episode, which the app's own player plays. */
		audioUrl?: string
		/** How long the Post is, in seconds, when known. */
		length?: number
		/** Where playback continues, in seconds. */
		start?: number
	} & Partial<MediaPlayerEvents> = $props()

	let media = $derived(postMedia({ link, postId, audioUrl }))
	let isVideo = $derived(
		media?.provider === 'youtube' ||
			media?.provider === 'vimeo' ||
			media?.provider === 'twitch',
	)
	let label = $derived(title.trim() || (isVideo ? m.video : m.episode))
	// The Spotify API's embed keeps the theme it opened with; reopening the Post follows a change.
	let spotifyTheme = $derived(theme.dark ? '0' : '1')
	/**
	 * Bandcamp's player is white unless told otherwise. Read once: following the
	 * theme would load it again and stop the music.
	 */
	const bandcampLook = untrack(() =>
		theme.dark ? 'bgcol=333333/linkcol=999999/' : '',
	)
	const startAt = untrack(() => start)
	const events: PlayerEvents = untrack(() => {
		const post = postId
		const report = onReport
		const controls = onControls
		return {
			onReport: (playerReport) => report(playerReport, post),
			onControls: (playerControls) => controls(playerControls, post),
		}
	})
	/** The players that are one embed the provider's API connects to. */
	let embed = $derived(
		media?.provider === 'youtube'
			? { src: youtubeEmbedSrc(media.id, startAt), connect: connectYouTube }
			: media?.provider === 'vimeo'
				? { src: vimeoEmbedSrc(media.id, startAt), connect: connectVimeo }
				: media?.provider === 'soundcloud'
					? { src: soundcloudEmbedSrc(media.id), connect: connectSoundCloud }
					: null,
	)
	/** Twitch's script is blocked: its plain embed plays. */
	let twitchPlain = $state(false)
	/** The Spotify API's own embed took over from the plain one. */
	let spotifyApi = $state(false)

	const connected: Attachment<HTMLIFrameElement> = (iframe) =>
		untrack(() => embed?.connect(iframe, startAt, events))

	const twitch: Attachment<HTMLElement> = (host) =>
		untrack(() => {
			if (media?.provider !== 'twitch') return
			return connectTwitch(
				host,
				{ videoId: media.id, title: label, start: startAt },
				{ ...events, onBlocked: () => (twitchPlain = true) },
			)
		})

	const spotify: Attachment<HTMLElement> = (host) =>
		untrack(() => {
			if (media?.provider !== 'spotify') return
			// Focus moving into the plain embed means the reader used it: it keeps playing.
			let plainUsed = false
			const onBlur = () => {
				if (document.activeElement === host.previousElementSibling)
					plainUsed = true
			}
			window.addEventListener('blur', onBlur)
			const disconnect = connectSpotify(
				host,
				{ episodeId: media.id, theme: spotifyTheme, start: startAt },
				{
					...events,
					onReady: () => {
						window.removeEventListener('blur', onBlur)
						onBlur()
						if (plainUsed) return false
						spotifyApi = true
						return true
					},
				},
			)
			return () => {
				window.removeEventListener('blur', onBlur)
				disconnect()
			}
		})
</script>

{#if media?.provider === 'audio'}
	<EpisodePlayer
		src={media.id}
		title={label}
		original={httpLink(link)}
		start={startAt}
		{length}
		speed={speed.value}
		onSpeed={(next) => speed.choose(next)}
		{events}
	/>
{:else if media?.provider === 'twitch' && !twitchPlain}
	<!-- Twitch's script puts its player here. -->
	<div
		class="grid aspect-video w-full overflow-hidden rounded-2xl bg-black scheme-light"
		{@attach twitch}
	></div>
{:else if isVideo}
	<!-- In its own light scheme an embed keeps the black behind it, not white. -->
	<div class="aspect-video w-full overflow-hidden rounded-2xl bg-black">
		<iframe
			class="block aspect-video w-full border-0 scheme-light"
			src={media?.provider === 'twitch'
				? twitchEmbedSrc(media.id, startAt)
				: embed?.src}
			title={label}
			allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
			allowfullscreen
			loading="lazy"
			referrerpolicy="strict-origin-when-cross-origin"
			{@attach connected}
		></iframe>
	</div>
{:else if media?.provider === 'soundcloud' || media?.provider === 'bandcamp'}
	<div
		class="w-full min-w-0 max-w-[38rem] overflow-hidden rounded-xl bg-reader"
	>
		{#if media.provider === 'soundcloud'}
			<iframe
				class="block h-[166px] w-full border-0"
				src={embed?.src}
				title={label}
				allow="autoplay; encrypted-media"
				loading="lazy"
				referrerpolicy="strict-origin-when-cross-origin"
				{@attach connected}
			></iframe>
		{:else}
			<iframe
				class="block h-30 w-full border-0"
				src="https://bandcamp.com/EmbeddedPlayer/{media.id}/size=large/{bandcampLook}tracklist=false/artwork=small/"
				title={label}
				allow="autoplay; encrypted-media"
				loading="lazy"
				referrerpolicy="strict-origin-when-cross-origin"
			></iframe>
		{/if}
	</div>
{:else if media?.provider === 'spotify'}
	<div
		class="w-full min-w-0 max-w-[38rem] overflow-hidden rounded-xl bg-reader"
		style="border-radius: 12px"
	>
		{#if !spotifyApi}
			<iframe
				class="block h-[152px] w-full border-0 rounded-xl"
				style="border-radius: 12px"
				src="https://open.spotify.com/embed/episode/{media.id}?theme={spotifyTheme}"
				title={label}
				allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
				loading="lazy"
				referrerpolicy="strict-origin-when-cross-origin"
			></iframe>
		{/if}
		<!-- The Spotify API puts its own embed here; hidden until it plays. -->
		<div
			class={spotifyApi ? 'leading-none' : 'hidden'}
			data-spotify-api
			{@attach spotify}
		></div>
	</div>
{/if}
