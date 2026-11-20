<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'

	import { youtubeId, spotifyEpisodeId } from '#lib/reader/media.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'

	let { link, title }: { link: string; title: string } = $props()

	let videoId = $derived(youtubeId(link))
	let episodeId = $derived(spotifyEpisodeId(link))
	let label = $derived(title.trim() || (videoId ? m.video : m.episode))
	let spotifyTheme = $derived(theme.dark ? '0' : '1')
</script>

{#if videoId}
	<div class="aspect-video w-full overflow-hidden rounded-2xl bg-black">
		<iframe
			class="block aspect-video w-full border-0"
			src="https://www.youtube-nocookie.com/embed/{videoId}"
			title={label}
			allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
			allowfullscreen
			loading="lazy"
			referrerpolicy="strict-origin-when-cross-origin"
		></iframe>
	</div>
{:else if episodeId}
	<div
		class="w-full min-w-0 max-w-[38rem] overflow-hidden rounded-xl bg-reader"
		style="border-radius: 12px"
	>
		<iframe
			class="block h-[152px] w-full border-0 rounded-xl"
			style="border-radius: 12px"
			src="https://open.spotify.com/embed/episode/{episodeId}?theme={spotifyTheme}"
			title={label}
			allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
			loading="lazy"
			referrerpolicy="strict-origin-when-cross-origin"
		></iframe>
	</div>
{/if}
