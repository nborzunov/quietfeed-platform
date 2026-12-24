/* Twitch's player script behind the surface of `players.ts`. */
import { guard, loadApi, seekWatch, type PlayerEvents } from './players.ts'

const TWITCH_API = 'https://player.twitch.tv/js/embed/v1.js'
/** How often a playing Twitch player is asked where it is (it sends no time updates). */
const POLL_MS = 1000

type TwitchPlayer = {
	addEventListener(
		event: 'ready' | 'play' | 'playing' | 'pause' | 'ended' | 'seek',
		listener: (data?: { position?: number }) => void,
	): void
	getCurrentTime(): number
	getDuration(): number
	play(): void
	pause(): void
	seek(seconds: number): void
	destroy(): void
}

type TwitchApi = {
	Player: new (
		host: HTMLElement,
		options: {
			video: string
			/** The sites that show the player: Twitch refuses any other. */
			parent: string[]
			time: string
			autoplay: boolean
			width: string
			height: string
		},
	) => TwitchPlayer
}

function twitchApi(): Promise<TwitchApi> {
	return loadApi(TWITCH_API, (win, resolve) => () => {
		const { Twitch } = win as { Twitch?: TwitchApi }
		if (Twitch) resolve(Twitch)
	})
}

const startTime = (start: number) => `${Math.floor(start)}s`

/** The embed address for a Twitch broadcast, for when the script is blocked. */
export function twitchEmbedSrc(videoId: string, start: number): string {
	return `https://player.twitch.tv/?${new URLSearchParams({
		video: videoId,
		parent: location.hostname,
		time: startTime(start),
		autoplay: 'false',
	})}`
}

/**
 * Puts Twitch's own player in `host`: its script connects to no other embed.
 * It starts at `start` seconds itself. Calls `onBlocked` when the script gives
 * no player. Returns the disconnect.
 */
export function connectTwitch(
	host: HTMLElement,
	options: { videoId: string; title: string; start: number },
	events: PlayerEvents & { onBlocked: () => void },
): () => void {
	let stopped = false
	let player: TwitchPlayer | undefined
	let poll: ReturnType<typeof setInterval> | undefined
	let release: (() => void) | undefined
	let position = options.start
	let playing = false
	/** When `place` was last asked. */
	let askedAt = 0
	const seek = seekWatch()

	const follow = (created: TwitchPlayer) => {
		/**
		 * Where it is. A player that names 0 while it plays has not told its place:
		 * the clock then counts on from the last known one. Twitch documents no
		 * event for ads or buffering and no speed, so it counts through them.
		 */
		const place = () => {
			const played = playing ? (performance.now() - askedAt) / 1000 : 0
			askedAt = performance.now()
			return created.getCurrentTime() || position + played
		}
		const report = (now = place()) => {
			if (stopped || seek.isOld(now)) return
			position = now
			events.onReport({ position, duration: created.getDuration(), playing })
		}
		const plays = (now: boolean, end?: () => number) => () => {
			const at = end?.() ?? place()
			playing = now
			clearInterval(poll)
			if (stopped) return
			if (playing) poll = setInterval(report, POLL_MS)
			report(at)
		}
		created.addEventListener('play', plays(true))
		created.addEventListener('playing', plays(true))
		created.addEventListener('pause', plays(false))
		// A finished broadcast becomes read, wherever its last report was.
		created.addEventListener(
			'ended',
			plays(false, () => created.getDuration()),
		)
		// Paused, it names a new place only here.
		created.addEventListener('seek', (data) => report(data?.position))
		created.addEventListener('ready', () => {
			if (stopped || release) return
			release = events.onControls({
				toggle: () => guard(() => (playing ? created.pause() : created.play())),
				seekBy: (seconds) =>
					guard(() => {
						const end = created.getDuration() || Infinity
						const to = Math.min(Math.max(0, position + seconds), end)
						// Keys pressed quickly add up before the player answers.
						seek.sent(position, to)
						position = to
						created.seek(to)
					}),
			})
		})
	}

	twitchApi()
		.then(({ Player }) => {
			if (stopped) return
			player = new Player(host, {
				video: options.videoId,
				parent: [location.hostname],
				time: startTime(options.start),
				autoplay: false,
				width: '100%',
				height: '100%',
			})
			host.querySelector('iframe')?.setAttribute('title', options.title)
			follow(player)
		})
		.catch(() => {
			if (!stopped) events.onBlocked()
		})

	return () => {
		if (stopped) return
		stopped = true
		clearInterval(poll)
		release?.()
		guard(() => player?.destroy())
	}
}
