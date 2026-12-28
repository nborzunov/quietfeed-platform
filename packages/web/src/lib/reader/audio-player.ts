/*
 * The app's own player for an RSS podcast's episode: one `<audio>` element
 * behind the surface of `players.ts`. Nothing loads before the reader presses
 * play; until then a new place is only remembered.
 */
import { writable } from 'svelte/store'
import type { PlayerEvents } from './players.ts'

/** The seconds the player's own buttons move by. */
export const BACK_SECONDS = 15
export const AHEAD_SECONDS = 30

export type AudioPlayerView = {
	/** `loading`: the reader pressed play and nothing is heard yet. */
	state: 'paused' | 'loading' | 'playing' | 'failed'
	/** In seconds. */
	position: number
	/** In seconds; 0 while unknown. */
	duration: number
}

/** The parts of an `<audio>` element the player uses. */
export type AudioElement = Pick<
	HTMLAudioElement,
	| 'currentTime'
	| 'duration'
	| 'paused'
	| 'readyState'
	| 'playbackRate'
	| 'defaultPlaybackRate'
	| 'play'
	| 'pause'
	| 'load'
	| 'addEventListener'
	| 'removeEventListener'
>

const HAVE_METADATA = 1

const known = (seconds: number) =>
	Number.isFinite(seconds) && seconds > 0 ? seconds : 0

export function createAudioPlayer(
	options: {
		/** Where playback continues, in seconds. */
		start: number
		/** How long the episode is, as far as the app knows. */
		length?: number
		speed: number
	},
	events: PlayerEvents,
) {
	let view: AudioPlayerView = {
		state: 'paused',
		position: options.start,
		duration: known(options.length ?? 0),
	}
	const store = writable(view)
	const patch = (change: Partial<AudioPlayerView>) => {
		view = { ...view, ...change }
		store.set(view)
	}
	let speed = options.speed
	let audio: AudioElement | null = null

	const loaded = () => audio !== null && audio.readyState >= HAVE_METADATA
	const report = () =>
		events.onReport({
			position: view.position,
			duration: view.duration,
			playing: view.state === 'playing',
		})
	const applySpeed = () => {
		if (!audio) return
		// Loading a file sets the speed back to the default one.
		audio.defaultPlaybackRate = speed
		audio.playbackRate = speed
	}

	function play() {
		if (!audio) return
		// A file that failed is asked for again, from the place it stopped at.
		if (view.state === 'failed') audio.load()
		patch({ state: 'loading' })
		audio.play().catch((error: unknown) => {
			if (view.state !== 'loading') return
			const name = error instanceof Error ? error.name : ''
			// The browser wants a press first, or pause came before the sound.
			const refused = name === 'NotAllowedError' || name === 'AbortError'
			patch({ state: refused ? 'paused' : 'failed' })
		})
	}

	function toggle() {
		if (view.state === 'playing' || view.state === 'loading') {
			audio?.pause()
			patch({ state: 'paused' })
		} else play()
	}

	function seek(to: number) {
		const position = Math.min(Math.max(0, to), view.duration || Infinity)
		patch({ position })
		if (audio && loaded()) audio.currentTime = position
		report()
	}

	const seekBy = (seconds: number) => seek(view.position + seconds)

	const listeners = {
		loadedmetadata() {
			if (!audio) return
			const duration = known(audio.duration)
			// A saved place past the end of a file that got shorter starts it over.
			const position = duration && view.position >= duration ? 0 : view.position
			patch({ duration: duration || view.duration, position })
			if (position > 0) audio.currentTime = position
		},
		durationchange() {
			if (audio && loaded() && known(audio.duration))
				patch({ duration: audio.duration })
		},
		timeupdate() {
			if (!audio || !loaded()) return
			patch({ position: audio.currentTime })
			report()
		},
		playing() {
			patch({ state: 'playing' })
			report()
		},
		waiting() {
			if (view.state === 'playing') patch({ state: 'loading' })
		},
		pause() {
			if (view.state === 'failed') return
			patch({ state: 'paused' })
			report()
		},
		ended() {
			patch({ state: 'paused', position: view.duration })
			report()
		},
		error() {
			patch({ state: 'failed' })
		},
	}

	return {
		subscribe: store.subscribe,
		/** Takes the element; returns the function that lets it go. */
		connect(element: AudioElement): () => void {
			audio = element
			applySpeed()
			for (const [name, listener] of Object.entries(listeners))
				element.addEventListener(name, listener)
			const release = events.onControls({ toggle, seekBy })
			return () => {
				for (const [name, listener] of Object.entries(listeners))
					element.removeEventListener(name, listener)
				release()
				element.pause()
				audio = null
			}
		},
		toggle,
		seek,
		seekBy,
		setSpeed(next: number) {
			speed = next
			applySpeed()
		},
	}
}
