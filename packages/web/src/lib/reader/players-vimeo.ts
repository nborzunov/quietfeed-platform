/* The Vimeo Player API behind the surface of `players.ts`. */
import { guard, loadApi, seekWatch, type PlayerEvents } from './players.ts'

const VIMEO_API = 'https://player.vimeo.com/api/player.js'

type Progress = { seconds: number; duration: number }

type VimeoPlayer = {
	on(
		event: 'play' | 'pause' | 'ended' | 'timeupdate' | 'seeked',
		listener: (progress: Progress) => void,
	): void
	ready(): Promise<void>
	getDuration(): Promise<number>
	play(): Promise<void>
	pause(): Promise<void>
	setCurrentTime(seconds: number): Promise<number>
}

type VimeoWindow = {
	Vimeo?: { Player: new (iframe: HTMLIFrameElement) => VimeoPlayer }
}

function vimeoApi(): Promise<NonNullable<VimeoWindow['Vimeo']>> {
	return loadApi(VIMEO_API, (win, resolve) => () => {
		const { Vimeo } = win as VimeoWindow
		if (Vimeo) resolve(Vimeo)
	})
}

/** The embed address for a Vimeo video, starting at `start` seconds. */
export function vimeoEmbedSrc(videoId: string, start: number): string {
	const url = new URL(`https://player.vimeo.com/video/${videoId}`)
	url.searchParams.set('dnt', '1')
	if (start > 0) url.hash = `t=${Math.floor(start)}s`
	return url.toString()
}

/**
 * Connects the Vimeo Player API to an embed made by `vimeoEmbedSrc` (the embed
 * starts at the saved position itself). Returns the disconnect.
 */
export function connectVimeo(
	iframe: HTMLIFrameElement,
	start: number,
	events: PlayerEvents,
): () => void {
	let stopped = false
	let release: (() => void) | undefined
	let position = start
	let duration = 0
	let playing = false
	const seek = seekWatch()
	/** A call the player refuses changes nothing. */
	const ask = (call: () => Promise<unknown>) =>
		void guard(() => call().catch(() => {}))

	const connect = async () => {
		const { Player } = await vimeoApi()
		if (stopped) return
		const player = new Player(iframe)
		const follow = (now?: boolean) => (progress: Progress) => {
			if (stopped) return
			playing = now ?? playing
			if (seek.isOld(progress.seconds)) return
			position = progress.seconds
			duration = progress.duration
			events.onReport({ position, duration, playing })
		}
		player.on('play', follow(true))
		player.on('pause', follow(false))
		player.on('ended', follow(false))
		player.on('timeupdate', follow())
		player.on('seeked', follow())
		await player.ready()
		duration = await player.getDuration()
		if (stopped) return
		release = events.onControls({
			toggle: () => ask(() => (playing ? player.pause() : player.play())),
			seekBy: (seconds) => {
				const to = Math.min(Math.max(0, position + seconds), duration)
				// Keys pressed quickly add up before the player answers.
				seek.sent(position, to)
				position = to
				ask(() => player.setCurrentTime(to))
			},
		})
	}
	connect().catch(() => {
		// Blocked or missing: the plain embed keeps playing.
	})

	return () => {
		stopped = true
		release?.()
	}
}
