// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	PLAYBACK_SAVE_INTERVAL_MS,
	playbackProgress,
	resumePosition,
	secondsLeft,
	showsPlaybackProgress,
	toPlayback,
	type Playback,
} from '../../../../api/src/domain/userPosts/playback.ts'
import * as api from '../api.ts'
import type { ShortcutHandlers } from '../shortcuts/dispatch.ts'

export { resumePosition, showsPlaybackProgress, type Playback }

/** What an embedded player reports: its position and duration in seconds, and whether it plays. */
export type PlayerReport = {
	position: number
	duration: number
	playing: boolean
}

/** What the player keys can do with an embedded player whose API answered. */
export type PlayerControls = {
	toggle: () => void
	seekBy: (seconds: number) => void
}

export type PlaybackSave = {
	userId: string
	postId: string
	playback: Playback
	/** The reader is leaving: the request must outlive the page. */
	keepalive: boolean
}

type PlaybackEffects = {
	save?: (save: PlaybackSave) => Promise<{ read: boolean; playback: Playback }>
	/** The server saved a position; `read` is true once it reached about 90%. */
	onSaved: (
		postId: string,
		change: { read: boolean; playback: Playback },
	) => void
	now?: () => number
}

/** The seconds the arrow keys move the player by. */
export const SEEK_SECONDS = 10

/** "24 min left": whole minutes, rounded up, at least one. */
export function playbackMinutesLeft(playback: Playback): number {
	return Math.max(1, Math.ceil(secondsLeft(playback) / 60))
}

/**
 * What a Post row shows of its progress: a video or podcast started and not
 * yet about finished. Articles, and Posts without a position, show nothing.
 */
export function rowPlayback(
	kind: string | undefined,
	playback: Playback | undefined,
): { share: number; minutesLeft: number } | null {
	if ((kind !== 'video' && kind !== 'podcast') || !playback) return null
	if (!showsPlaybackProgress(playback)) return null
	return {
		share: playbackProgress(playback),
		minutesLeft: playbackMinutesLeft(playback),
	}
}

/**
 * The open video or podcast's playback: saves where the reader is at most
 * every 10 seconds while it plays, at once on pause and on leaving the Post,
 * and lets the player keys reach the embedded player. A Post without a
 * working player API (blocked scripts) saves nothing and leaves the keys to
 * the browser.
 */
function saveToApi({ userId, postId, playback, keepalive }: PlaybackSave) {
	return api.savePlayback({ userId, postId, playback }, { keepalive })
}

export function createPlaybackSession(effects: PlaybackEffects) {
	const now = effects.now ?? (() => Date.now())
	const save = effects.save ?? saveToApi
	type Open = {
		userId: string
		postId: string
		/** The last position the player reported. */
		last: Playback | null
		/** The last position sent to the server. */
		sent: Playback | null
		playing: boolean
		/** It played in this visit: before that, a report is the player loading, not the reader's position. */
		played: boolean
		/** When the last save was sent, or playing started. */
		since: number
		controls: PlayerControls | null
	}
	let open: Open | null = null
	// Saves go one after another, so an older position never lands last.
	let queue: Promise<void> = Promise.resolve()

	function send(target: Open, keepalive: boolean) {
		const playback = target.last
		if (!playback) return
		if (
			target.sent?.position === playback.position &&
			target.sent.duration === playback.duration
		)
			return
		target.sent = playback
		target.since = now()
		const { userId, postId } = target
		queue = queue.then(async () => {
			try {
				const saved = await save({ userId, postId, playback, keepalive })
				effects.onSaved(postId, saved)
			} catch {
				// A lost position is a convenience lost: the next save carries it again.
				if (target.sent === playback) target.sent = null
			}
		})
	}

	function leave() {
		const left = open
		open = null
		if (left?.played) send(left, true)
	}

	const withControls =
		(allowed: () => boolean, run: (controls: PlayerControls) => void) => () => {
			const controls = open?.controls
			if (!controls || !allowed()) return false
			run(controls)
		}

	return {
		/** The reader opened a Post (the one before it is left). */
		open(postId: string, userId: string) {
			if (open?.postId === postId && open.userId === userId) return
			leave()
			open = {
				userId,
				postId,
				last: null,
				sent: null,
				playing: false,
				played: false,
				since: now(),
				controls: null,
			}
		},
		/** The reader left the open Post: its last position is saved. */
		leave,
		/** The page is hidden or closing: save the last position now, kept alive past the page. */
		flush() {
			if (open?.played) send(open, true)
		},
		/** The open Post's player API answered; the returned function lets it go. */
		attach(controls: PlayerControls): () => void {
			const target = open
			if (target) target.controls = controls
			return () => {
				if (target?.controls === controls) target.controls = null
			}
		},
		/** A report from the open Post's player. */
		report(report: PlayerReport) {
			const target = open
			const playback = toPlayback(report.position, report.duration)
			if (!target || !playback) return
			target.last = playback
			const wasPlaying = target.playing
			target.playing = report.playing
			if (!report.playing) {
				if (target.played && (wasPlaying || target.sent === null))
					send(target, false)
				return
			}
			if (!target.played) {
				target.played = true
				// The 10 seconds count from when playing starts.
				target.since = now()
				return
			}
			if (now() - target.since >= PLAYBACK_SAVE_INTERVAL_MS) send(target, false)
		},
		/** The player keys: Space only while the reader has focus, the arrows where they move nothing else. */
		shortcuts(focus: {
			readerHasFocus: () => boolean
			arrowsFree: () => boolean
		}): ShortcutHandlers {
			return {
				'playback.toggle': withControls(focus.readerHasFocus, (controls) =>
					controls.toggle(),
				),
				'playback.back': withControls(focus.arrowsFree, (controls) =>
					controls.seekBy(-SEEK_SECONDS),
				),
				'playback.forward': withControls(focus.arrowsFree, (controls) =>
					controls.seekBy(SEEK_SECONDS),
				),
			}
		},
	}
}
