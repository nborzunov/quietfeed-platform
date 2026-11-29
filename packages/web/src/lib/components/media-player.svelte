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
	 * scripts) the plain embed plays as before. Key it by Post: `start` and the
	 * events are read once, so a saved position never reloads the embed.
	 */
	let {
		link,
		title,
		start = 0,
		onReport = () => {},
		onControls = () => () => {},
	}: {
		link: string
		title: string
		/** Where playback continues, in seconds. */
		start?: number
	} & Partial<PlayerEvents> = $props()

	let videoId = $derived(youtubeId(link))
	let episodeId = $derived(spotifyEpisodeId(link))
	let label = $derived(title.trim() || (videoId ? m.video : m.episode))
	let spotifyTheme = $derived(theme.dark ? '0' : '1')
	const startAt = untrack(() => start)
	const events: PlayerEvents = {
		onReport: (report) => onReport(report),
		onControls: (controls) => onControls(controls),
	}
	let youtubeSrc = $derived(videoId ? youtubeEmbedSrc(videoId, startAt) : '')
	/** The Spotify API's own embed took over from the plain one. */
	let spotifyApi = $state(false)

	const youtube: Attachment<HTMLIFrameElement> = (iframe) =>
		untrack(() => connectYouTube(iframe, events))

	const spotify: Attachment<HTMLElement> = (host) =>
		untrack(() => {
			if (!episodeId) return
			return connectSpotify(
				host,
				{ episodeId, theme: spotifyTheme, start: startAt },
				{
					...events,
					onReady: () => {
						// The reader already started the plain embed (just before it): it keeps playing.
						const plain = host.previousElementSibling
						if (plain && document.activeElement === plain) return false
						spotifyApi = true
						return true
					},
				},
			)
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
