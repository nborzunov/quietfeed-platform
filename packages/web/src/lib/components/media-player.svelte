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

	import { youtubeId, spotifyEpisodeId } from '#lib/reader/media.ts'
	import {
		connectSpotify,
		connectYouTube,
		youtubeEmbedSrc,
		type PlayerEvents,
	} from '#lib/reader/players.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'

	/**
	 * The embedded YouTube or Spotify player. With its provider's API it
	 * reports the position and takes the player keys; without it (blocked
	 * scripts) the plain embed plays as before. Key it by Post: the Post, `start`
	 * and the events are read once, so a saved position never reloads the embed
	 * and a report never reaches the next Post.
	 */
	let {
		postId,
		link,
		title,
		start = 0,
		onReport = () => {},
		onControls = () => () => {},
	}: {
		postId: string
		link: string
		title: string
		/** Where playback continues, in seconds. */
		start?: number
	} & Partial<MediaPlayerEvents> = $props()

	let videoId = $derived(youtubeId(link))
	let episodeId = $derived(spotifyEpisodeId(link))
	let label = $derived(title.trim() || (videoId ? m.video : m.episode))
	// The Spotify API's embed keeps the theme it opened with; reopening the Post follows a change.
	let spotifyTheme = $derived(theme.dark ? '0' : '1')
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
	let youtubeSrc = $derived(videoId ? youtubeEmbedSrc(videoId, startAt) : '')
	/** The Spotify API's own embed took over from the plain one. */
	let spotifyApi = $state(false)

	const youtube: Attachment<HTMLIFrameElement> = (iframe) =>
		untrack(() => connectYouTube(iframe, startAt, events))

	const spotify: Attachment<HTMLElement> = (host) =>
		untrack(() => {
			if (!episodeId) return
			// Focus moving into the plain embed means the reader used it: it keeps playing.
			let plainUsed = false
			const onBlur = () => {
				if (document.activeElement === host.previousElementSibling)
					plainUsed = true
			}
			window.addEventListener('blur', onBlur)
			const disconnect = connectSpotify(
				host,
				{ episodeId, theme: spotifyTheme, start: startAt },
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

{#if videoId}
	<div class="aspect-video w-full overflow-hidden rounded-2xl bg-black">
		<iframe
			class="block aspect-video w-full border-0"
			src={youtubeSrc}
			title={label}
			allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
			allowfullscreen
			loading="lazy"
			referrerpolicy="strict-origin-when-cross-origin"
			{@attach youtube}
		></iframe>
	</div>
{:else if episodeId}
	<div
		class="w-full min-w-0 max-w-[38rem] overflow-hidden rounded-xl bg-reader"
		style="border-radius: 12px"
	>
		{#if !spotifyApi}
			<iframe
				class="block h-[152px] w-full border-0 rounded-xl"
				style="border-radius: 12px"
				src="https://open.spotify.com/embed/episode/{episodeId}?theme={spotifyTheme}"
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
