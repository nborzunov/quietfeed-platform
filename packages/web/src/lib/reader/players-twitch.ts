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

/** The embed address for a Twitch broadcast: all that Twitch is told about it. */
export function twitchEmbedSrc(videoId: string, start: number): string {
	return `https://player.twitch.tv/?${new URLSearchParams({
		video: videoId,
		parent: location.hostname,
		time: startTime(start),
		autoplay: 'false',
	})}`
}

/**
 * The box Twitch's script puts its frame in, kept outside the page. The script
 * writes the whole address of the open page (the Post and the list) into the
 * frame's address, and no option of its own prevents that. So the frame it
 * appends here moves on to `host` with the address `src`, before it loads. A
 * frame added any other way stays outside the page, where it loads nothing.
 */
function frameSlot(host: HTMLElement, src: string, title: string): HTMLElement {
	const slot = document.createElement('div')
	slot.appendChild = <T extends Node>(node: T): T => {
		if (!(node instanceof HTMLIFrameElement)) return node
		node.src = src
		node.title = title
		return host.appendChild(node)
	}
	return slot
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
	const seek = seekWatch()

	const follow = (created: TwitchPlayer) => {
		const tell = (now: number) => {
			if (stopped) return
			position = now
			events.onReport({ position, duration: created.getDuration(), playing })
		}
		const report = (now = created.getCurrentTime()) => {
			if (!seek.isOld(now)) tell(now)
		}
		const plays = (now: boolean) => () => {
			playing = now
			clearInterval(poll)
			if (stopped) return
			if (playing) poll = setInterval(report, POLL_MS)
			report()
		}
		created.addEventListener('play', plays(true))
		created.addEventListener('playing', plays(true))
		created.addEventListener('pause', plays(false))
		// A finished broadcast becomes read, wherever its last report was.
		created.addEventListener('ended', () => {
			playing = false
			clearInterval(poll)
			seek.ended()
			tell(created.getDuration())
		})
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
			const src = twitchEmbedSrc(options.videoId, options.start)
			player = new Player(frameSlot(host, src, options.title), {
				video: options.videoId,
				parent: [location.hostname],
				time: startTime(options.start),
				autoplay: false,
				width: '100%',
				height: '100%',
			})
			if (!host.querySelector('iframe')) {
				guard(() => player?.destroy())
				throw new Error('Twitch placed its frame another way')
			}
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
