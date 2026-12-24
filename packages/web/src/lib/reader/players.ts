/*
 * The YouTube IFrame API and the Spotify iFrame API behind one small surface:
 * each reports the position (seconds) and lets the player keys play, pause and
 * seek. Every call into a provider is guarded: a blocked script, a missing API
 * or a player that throws leaves the plain embed playing, with no error shown.
 */
import type { PlayerControls, PlayerReport } from './playback.ts'

export type PlayerEvents = {
	onReport: (report: PlayerReport) => void
	/** The provider's API answered: the player keys can reach it. Returns a function that lets it go. */
	onControls: (controls: PlayerControls) => () => void
}

/** How long a provider's script may take before the plain embed is kept. */
const SCRIPT_TIMEOUT_MS = 10_000
/** How often a playing YouTube player is asked where it is (it sends no time updates). */
const YOUTUBE_POLL_MS = 1000

const YOUTUBE_API = 'https://www.youtube.com/iframe_api'
const SPOTIFY_API = 'https://open.spotify.com/embed/iframe-api/v1'

type YouTubePlayer = {
	getCurrentTime(): number
	getDuration(): number
	getPlayerState(): number
	playVideo(): void
	pauseVideo(): void
	seekTo(seconds: number, allowSeekAhead: boolean): void
}

type YouTubeNamespace = {
	Player: new (
		element: HTMLIFrameElement,
		options: {
			events: {
				onReady?: () => void
				onStateChange?: () => void
			}
		},
	) => YouTubePlayer
}

type SpotifyController = {
	addListener(
		event: 'ready' | 'playback_update',
		listener: (event: {
			data?: { isPaused?: boolean; position?: number; duration?: number }
		}) => void,
	): void
	togglePlay(): void
	seek(seconds: number): void
	destroy(): void
}

type SpotifyApi = {
	createController(
		element: HTMLElement,
		options: { url: string; width: string; height: number },
		ready: (controller: SpotifyController) => void,
	): void
}

type ProviderWindow = Window & {
	YT?: Partial<YouTubeNamespace>
	onYouTubeIframeAPIReady?: () => void
	onSpotifyIframeApiReady?: (api: SpotifyApi) => void
}

/** YouTube player states that mean it plays: playing, and buffering (after a seek, say), which is no pause. */
const YOUTUBE_PLAYING = new Set([1, 3])

const loads = new Map<string, Promise<unknown>>()

/**
 * Loads a provider's script once and resolves with what its ready callback
 * gives. A failed or slow load is forgotten, so a later Post tries again.
 */
export function loadApi<T>(
	src: string,
	/** Calls `resolve` from the provider's own callback; `loaded` runs once the script did. */
	ready: (
		win: ProviderWindow,
		resolve: (api: T) => void,
	) => (() => void) | void,
): Promise<T> {
	const loaded = loads.get(src)
	if (loaded) return loaded as Promise<T>
	const promise = new Promise<T>((resolve, reject) => {
		const win = window as ProviderWindow
		const timer = setTimeout(
			() => reject(new Error('Player script timed out')),
			SCRIPT_TIMEOUT_MS,
		)
		const loaded = ready(win, (api) => {
			clearTimeout(timer)
			resolve(api)
		})
		const script = document.createElement('script')
		script.src = src
		script.async = true
		if (loaded) script.onload = loaded
		script.onerror = () => {
			clearTimeout(timer)
			script.remove()
			reject(new Error('Player script was blocked'))
		}
		document.head.append(script)
	})
	loads.set(src, promise)
	promise.catch(() => loads.delete(src))
	return promise
}

function youtubeApi(): Promise<YouTubeNamespace> {
	return loadApi<YouTubeNamespace>(YOUTUBE_API, (win, resolve) => {
		const done = () => {
			if (typeof win.YT?.Player === 'function')
				resolve(win.YT as YouTubeNamespace)
		}
		const previous = win.onYouTubeIframeAPIReady
		win.onYouTubeIframeAPIReady = () => {
			previous?.()
			done()
		}
		done()
	})
}

function spotifyApi(): Promise<SpotifyApi> {
	return loadApi<SpotifyApi>(SPOTIFY_API, (win, resolve) => {
		const previous = win.onSpotifyIframeApiReady
		win.onSpotifyIframeApiReady = (api) => {
			previous?.(api)
			resolve(api)
		}
	})
}

/** Runs a provider call; a provider that throws changes nothing. */
export function guard<T>(run: () => T): T | undefined {
	try {
		return run()
	} catch {
		return undefined
	}
}

/** How long a player may keep naming its old place after it was sent elsewhere. */
const SEEK_LANDS_MS = 5000

/** Tells a player's old place, which it still reports while it jumps, from its new one. */
export function seekWatch() {
	let jump: { from: number; to: number } | undefined
	let deadline = 0
	return {
		sent(from: number, to: number) {
			jump = { from, to }
			deadline = Date.now() + SEEK_LANDS_MS
		},
		/** Whether the reported `position` is from before the jump: nearer to where it began. */
		isOld(position: number): boolean {
			if (!jump) return false
			const { from, to } = jump
			const old = Math.abs(position - from) < Math.abs(position - to)
			if (old && Date.now() < deadline) return true
			jump = undefined
			return false
		},
		/** The player finished: whatever it names from now on is a new place. */
		ended() {
			jump = undefined
		},
	}
}

/** The embed address for a YouTube video with its API enabled, starting at `start` seconds. */
export function youtubeEmbedSrc(videoId: string, start: number): string {
	const url = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`)
	url.searchParams.set('enablejsapi', '1')
	if (start > 0) url.searchParams.set('start', String(Math.floor(start)))
	return url.toString()
}

/**
 * Connects the YouTube IFrame API to an embed made by `youtubeEmbedSrc` (the
 * embed starts at the saved position itself). Returns the disconnect.
 */
export function connectYouTube(
	iframe: HTMLIFrameElement,
	start: number,
	events: PlayerEvents,
): () => void {
	let stopped = false
	// Before it first plays, the player may not know it will start at `start`.
	let started = false
	let player: YouTubePlayer | null = null
	let poll: ReturnType<typeof setInterval> | undefined
	let release: (() => void) | undefined

	const report = () =>
		guard(() => {
			if (!player) return
			events.onReport({
				position: player.getCurrentTime(),
				duration: player.getDuration(),
				playing: YOUTUBE_PLAYING.has(player.getPlayerState()),
			})
		})
	const follow = () => {
		if (YOUTUBE_PLAYING.has(guard(() => player?.getPlayerState()) ?? -1))
			started = true
		clearInterval(poll)
		poll = undefined
		report()
		if (YOUTUBE_PLAYING.has(guard(() => player?.getPlayerState()) ?? -1))
			poll = setInterval(report, YOUTUBE_POLL_MS)
	}

	youtubeApi()
		.then((YT) => {
			if (stopped) return
			const created: YouTubePlayer | undefined = guard(
				() =>
					new YT.Player(iframe, {
						events: {
							onReady: () => {
								if (stopped || !created) return
								player = created
								release = events.onControls({
									toggle: () =>
										guard(() =>
											player && YOUTUBE_PLAYING.has(player.getPlayerState())
												? player.pauseVideo()
												: player?.playVideo(),
										),
									seekBy: (seconds) =>
										guard(() => {
											if (!player) return
											const from = started ? player.getCurrentTime() : start
											const to = from + seconds
											player.seekTo(
												Math.min(Math.max(0, to), player.getDuration()),
												true,
											)
											report()
										}),
								})
							},
							onStateChange: () => {
								if (!stopped) follow()
							},
						},
					}),
			)
		})
		.catch(() => {
			// Blocked or missing: the plain embed keeps playing.
		})

	// The container already saved this Post's last report when it left it.
	return () => {
		if (stopped) return
		stopped = true
		clearInterval(poll)
		release?.()
		player = null
	}
}

/**
 * Connects the Spotify iFrame API in `host`: it adds its own embed there and
 * asks `onReady` whether the plain embed can step aside for it (not when the
 * reader already started the plain one); if not, it removes itself. Spotify
 * cannot start at a position, so the first play seeks to `start` seconds.
 * Returns the disconnect.
 */
export function connectSpotify(
	host: HTMLElement,
	options: { episodeId: string; theme: string; start: number },
	events: PlayerEvents & { onReady: () => boolean },
): () => void {
	let stopped = false
	let controller: SpotifyController | null = null
	let release: (() => void) | undefined
	let resumed = options.start <= 0
	let position = 0
	let duration = 0
	let playing = false

	spotifyApi()
		.then((api) => {
			if (stopped) return
			// The API replaces the element it is given: give it one of its own.
			const slot = document.createElement('div')
			host.append(slot)
			guard(() =>
				api.createController(
					slot,
					{
						url: `https://open.spotify.com/episode/${options.episodeId}?theme=${options.theme}`,
						width: '100%',
						height: 152,
					},
					(created) => {
						if (stopped) {
							guard(() => created.destroy())
							return
						}
						controller = created
						created.addListener('ready', () => {
							if (stopped) return
							if (!events.onReady()) {
								stopped = true
								guard(() => created.destroy())
								controller = null
								return
							}
							release = events.onControls({
								toggle: () => guard(() => controller?.togglePlay()),
								seekBy: (seconds) =>
									guard(() => {
										const to = Math.min(
											Math.max(0, position + seconds),
											duration || position + seconds,
										)
										controller?.seek(Math.round(to))
									}),
							})
						})
						created.addListener('playback_update', ({ data }) => {
							if (stopped || !data) return
							position = (data.position ?? 0) / 1000
							duration = (data.duration ?? 0) / 1000
							playing = data.isPaused === false
							if (playing && !resumed) {
								resumed = true
								if (position < options.start - 2) {
									guard(() => controller?.seek(Math.round(options.start)))
									return
								}
							}
							events.onReport({ position, duration, playing })
						})
					},
				),
			)
		})
		.catch(() => {
			// Blocked or missing: the plain embed keeps playing.
		})

	return () => {
		if (stopped) return
		stopped = true
		release?.()
		guard(() => controller?.destroy())
		controller = null
	}
}
