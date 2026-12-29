<script lang="ts">
	import {
		FastForwardIcon,
		PauseIcon,
		PlayIcon,
		RewindIcon,
	} from 'phosphor-svelte'
	import { untrack } from 'svelte'
	import type { Attachment } from 'svelte/attachments'
	import ChoiceMenu from '#lib/components/search/choice-menu.svelte'
	import Spinner from '#lib/components/spinner.svelte'
	import Tip from '#lib/components/tip.svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import {
		AHEAD_SECONDS,
		BACK_SECONDS,
		createAudioPlayer,
	} from '#lib/reader/audio-player.ts'
	import type { PlayerEvents } from '#lib/reader/players.ts'
	import { SPEEDS } from '#lib/reader/speed-rule.ts'
	import { iconButtonClass, textButtonClass } from '#lib/reader/styles.ts'
	import { clock } from '#lib/reader/text.ts'

	/**
	 * An RSS podcast's episode: the app's own player, with its audio straight
	 * from the podcast's host. Key it by Post: the file, `start` and the events
	 * are read once.
	 */
	let {
		src,
		title,
		original,
		start,
		length,
		speed,
		onSpeed,
		events,
	}: {
		src: string
		title: string
		/** The episode's own page, offered when the audio can't play. */
		original: string | null
		/** Where playback continues, in seconds. */
		start: number
		length: number | undefined
		speed: number
		onSpeed: (speed: string) => void
		events: PlayerEvents
	} = $props()

	const player = untrack(() =>
		createAudioPlayer({ start, length, speed }, events),
	)
	const connected: Attachment<HTMLAudioElement> = (audio) =>
		untrack(() => player.connect(audio))

	let playing = $derived($player.state === 'playing')
	let loading = $derived($player.state === 'loading')
	let position = $derived(Math.floor($player.position))
	let duration = $derived(Math.floor($player.duration))
</script>

<div
	class="w-full min-w-0 rounded-2xl border border-line/70 bg-sunken p-3 sm:p-4"
	role="group"
	aria-label={m.audio.player(title)}
	data-episode-player
>
	<audio {src} preload="none" {@attach connected}></audio>
	<div class="flex items-center gap-1 sm:gap-2">
		<Tip content={m.audio.back(BACK_SECONDS)}>
			{#snippet trigger({ props })}<button
					{...props}
					type="button"
					class={iconButtonClass}
					aria-label={m.audio.back(BACK_SECONDS)}
					onclick={() => player.seekBy(-BACK_SECONDS)}
				>
					<RewindIcon size={20} weight="fill" aria-hidden="true" />
				</button>{/snippet}
		</Tip>
		<button
			type="button"
			class="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-ink text-canvas transition-colors duration-(--duration-control) ease-control hover:bg-ink/90"
			aria-label={playing || loading ? m.audio.pause : m.audio.play}
			onclick={player.toggle}
		>
			{#if loading}
				<Spinner size={20} />
			{:else if playing}
				<PauseIcon size={20} weight="fill" aria-hidden="true" />
			{:else}
				<PlayIcon size={20} weight="fill" aria-hidden="true" />
			{/if}
		</button>
		<Tip content={m.audio.ahead(AHEAD_SECONDS)}>
			{#snippet trigger({ props })}<button
					{...props}
					type="button"
					class={iconButtonClass}
					aria-label={m.audio.ahead(AHEAD_SECONDS)}
					onclick={() => player.seekBy(AHEAD_SECONDS)}
				>
					<FastForwardIcon size={20} weight="fill" aria-hidden="true" />
				</button>{/snippet}
		</Tip>
		<p class="min-w-0 flex-1 px-1 text-sm text-muted tabular-nums">
			{duration > 0
				? m.audio.time(clock(position), clock(duration))
				: clock(position)}
		</p>
		<ChoiceMenu
			label={m.audio.speed}
			value={String(speed)}
			align="end"
			options={SPEEDS.map((option) => ({
				value: String(option),
				label: m.audio.times(option),
			}))}
			onChange={(next) => {
				onSpeed(next)
				player.setSpeed(Number(next))
			}}
		/>
	</div>
	<input
		type="range"
		class="mt-2 block h-6 w-full accent-accent disabled:opacity-45"
		min="0"
		max={duration || 1}
		step="1"
		value={duration ? position : 0}
		disabled={duration === 0}
		aria-label={m.audio.position}
		aria-valuetext={m.audio.time(clock(position), clock(duration))}
		oninput={(event) => player.seek(event.currentTarget.valueAsNumber)}
	/>
	{#if $player.state === 'failed'}
		<div
			class="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-muted"
			role="status"
		>
			<p>{m.audio.failed}</p>
			<button type="button" class={textButtonClass} onclick={player.toggle}>
				{m.audio.retry}
			</button>
			{#if original}
				<a
					class={textButtonClass}
					href={original}
					target="_blank"
					rel="noreferrer"
				>
					{m.openOriginal}
				</a>
			{/if}
		</div>
	{/if}
</div>
