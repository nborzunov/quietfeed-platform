/* The SoundCloud Widget API behind the surface of `players.ts`. */
import { guard, loadApi, seekWatch, type PlayerEvents } from './players.ts'

const SOUNDCLOUD_API = 'https://w.soundcloud.com/player/api.js'

type WidgetEvent = 'ready' | 'play' | 'pause' | 'finish' | 'playProgress'

type SoundCloudWidget = {
	bind(
		event: WidgetEvent,
		listener: (progress?: { currentPosition?: number }) => void,
	): void
	unbind(event: WidgetEvent): void
	/** Times are in milliseconds. */
	getDuration(give: (duration: number) => void): void
	seekTo(position: number): void
	toggle(): void
}

type SoundCloudWindow = {
	SC?: { Widget?: (iframe: HTMLIFrameElement) => SoundCloudWidget }
}
type CreateWidget = (iframe: HTMLIFrameElement) => SoundCloudWidget

const EVENTS: readonly WidgetEvent[] = [
	'ready',
	'play',
	'pause',
	'finish',
	'playProgress',
]

function soundcloudApi(): Promise<CreateWidget> {
	return loadApi<CreateWidget>(SOUNDCLOUD_API, (win, resolve) => () => {
		const create = (win as SoundCloudWindow).SC?.Widget
		if (create) resolve(create)
	})
}

/** The embed address for a SoundCloud track. */
export function soundcloudEmbedSrc(track: string): string {
	const url = new URL('https://w.soundcloud.com/player/')
	url.searchParams.set('url', track)
	return url.toString()
}

/**
 * Connects the SoundCloud Widget API to an embed made by `soundcloudEmbedSrc`.
 * It cannot start at a position, so the first play seeks to `start` seconds.
 * Returns the disconnect.
 */
export function connectSoundCloud(
	iframe: HTMLIFrameElement,
	start: number,
	events: PlayerEvents,
): () => void {
	let stopped = false
	let widget: SoundCloudWidget | null = null
	let release: (() => void) | undefined
	/** It ignores a seek before it first plays: until then, moving only moves this. */
	let pending: number | null = start
	const seek = seekWatch()
	let position = start
	let duration = 0
	let playing = false

	const report = () => {
		if (!stopped && duration > 0)
			events.onReport({ position, duration, playing })
	}
	const seekTo = (seconds: number, from = position) => {
		const to = Math.max(0, duration ? Math.min(seconds, duration) : seconds)
		position = to
		if (pending !== null) {
			pending = to
			return
		}
		seek.sent(from, to)
		guard(() => widget?.seekTo(position * 1000))
	}

	soundcloudApi()
		.then((create) => {
			if (stopped) return
			const created = guard(() => create(iframe))
			if (!created) return
			widget = created
			created.bind('ready', () => {
				if (stopped || release) return
				created.getDuration((milliseconds) => {
					duration = milliseconds / 1000
				})
				release = events.onControls({
					toggle: () => guard(() => created.toggle()),
					seekBy: (seconds) => {
						seekTo(position + seconds)
						report()
					},
				})
			})
			created.bind('play', () => {
				playing = true
				// The first play starts at 0, whatever the reader saved.
				if (pending !== null) {
					const from = pending
					pending = null
					if (from > 0) seekTo(from, 0)
				}
				report()
			})
			created.bind('playProgress', (progress) => {
				if (!playing) return
				const now = (progress?.currentPosition ?? 0) / 1000
				if (seek.isOld(now)) return
				position = now
				report()
			})
			for (const event of ['pause', 'finish'] as const)
				created.bind(event, () => {
					playing = false
					if (event === 'finish') position = duration
					report()
				})
		})
		.catch(() => {
			// Blocked or missing: the plain embed keeps playing.
		})

	return () => {
		if (stopped) return
		stopped = true
		release?.()
		for (const event of EVENTS) guard(() => widget?.unbind(event))
		widget = null
	}
}
