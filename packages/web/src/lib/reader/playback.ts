// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	keepsPlayback,
	playbackProgress,
	resumePosition,
	secondsLeft,
	showsPlaybackProgress,
	toPlayback,
	type Playback,
} from '../../../../api/src/domain/userPosts/playback.ts'
import * as api from '../api.ts'
import type { ShortcutHandlers } from '../shortcuts/dispatch.ts'

export { keepsPlayback, resumePosition, showsPlaybackProgress, type Playback }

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

/** While playing, the position is saved at most this often. */
export const PLAYBACK_SAVE_INTERVAL_MS = 10_000

export type PlaybackSave = {
	userId: string
	postId: string
	playback: Playback
	/** The reader is leaving: the request must outlive the page. */
	keepalive: boolean
}

type PlaybackEffects = {
	save?: (
		save: PlaybackSave,
	) => Promise<{ finished: boolean; playback: Playback }>
	/**
	 * The server saved a position; `finished` when this save reached about 90%
	 * and read the Post. Only then does the read state change: a reply never
	 * undoes an `m` pressed while it was on its way. By then another account may
	 * have signed in: `userId` says whose position it is.
	 */
	onSaved: (
		postId: string,
		change: { finished: boolean; playback: Playback },
		userId: string,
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
	if (!keepsPlayback(kind) || !playback) return null
	if (!showsPlaybackProgress(playback)) return null
	return {
		share: playbackProgress(playback),
		minutesLeft: playbackMinutesLeft(playback),
	}
}

function saveToApi({ userId, postId, playback, keepalive }: PlaybackSave) {
	return api.savePlayback({ userId, postId, playback }, { keepalive })
}

/**
 * The open video or podcast's playback: saves where the reader is at most
 * every 10 seconds while it plays, at once on pause and on leaving the Post,
 * and lets the player keys reach the embedded player. A Post without a
 * working player API (blocked scripts) saves nothing and leaves the keys to
 * the browser.
 */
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
	/**
	 * The last position sent for each Post, and when the server had it. Until
	 * then, and for a Post asked for before then, it is newer than the loaded one.
	 */
	const sent = new Map<string, { playback: Playback; savedAt: number }>()
	/** Players that were ready before the page opened their Post. */
	const waiting = new Set<{ postId: string; run: () => void }>()
	const keyOf = (userId: string, postId: string) => `${userId} ${postId}`
	// Saves go one after another, so an older position never lands last
	// (except a closing page's, which cannot wait: see `send`).
	let queue: Promise<void> = Promise.resolve()

	async function deliver(target: Open, playback: Playback, keepalive: boolean) {
		const { userId, postId } = target
		try {
			const saved = await save({ userId, postId, playback, keepalive })
			const last = sent.get(keyOf(userId, postId))
			if (last?.playback === playback) last.savedAt = now()
			effects.onSaved(postId, saved, userId)
		} catch {
			// A lost position is a convenience lost: the next save carries it again.
			if (target.sent === playback) target.sent = null
		}
	}

	/**
	 * Saves the last report. `keepalive` outlives the page; `immediately` skips the
	 * queue, only for a page that is closing and cannot wait for the save
	 * before it (which may then land last, costing at most one interval).
	 */
	function send(target: Open, keepalive: boolean, immediately = false) {
		const playback = target.last
		if (!playback) return
		if (
			target.sent?.position === playback.position &&
			target.sent.duration === playback.duration
		)
			return
		target.sent = playback
		target.since = now()
		sent.set(keyOf(target.userId, target.postId), {
			playback,
			savedAt: Infinity,
		})
		if (immediately) void deliver(target, playback, keepalive)
		else queue = queue.then(() => deliver(target, playback, keepalive))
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
			for (const early of [...waiting])
				if (early.postId === postId) {
					waiting.delete(early)
					early.run()
				}
		},
		/**
		 * Runs once this Post is opened: a player with nothing to load is ready
		 * before that. Returns the function that stops waiting.
		 */
		whenOpened(postId: string, run: () => void): () => void {
			const early = { postId, run }
			waiting.add(early)
			return () => void waiting.delete(early)
		},
		/** The reader left the open Post: its last position is saved. */
		leave,
		/** The page is hidden or closing: save the last position now, kept alive past the page. */
		flush() {
			if (open?.played) send(open, true, true)
		},
		/**
		 * Where opening a Post continues: the loaded position, which may come from
		 * another device, unless this reader's last one here is newer. `askedAt`:
		 * when the Post was asked for, on this browser's clock.
		 */
		resumeAt(
			postId: string,
			loaded: Playback | undefined,
			userId = open?.userId ?? '',
			askedAt = Date.now(),
		): number {
			const last = sent.get(keyOf(userId, postId))
			return resumePosition(
				last && askedAt < last.savedAt ? last.playback : loaded,
			)
		},

		/**
		 * A Post's player API answered. Returns the function that lets it go,
		 * or null when that Post is not open.
		 */
		attach(controls: PlayerControls, postId: string): (() => void) | null {
			const target = open
			if (target?.postId !== postId) return null
			target.controls = controls
			return () => {
				if (target.controls === controls) target.controls = null
			}
		},
		/** A report from a Post's player; one from a Post no longer open is dropped. */
		report(report: PlayerReport, postId: string) {
			const target = open
			const playback = toPlayback(report.position, report.duration)
			if (!target || target.postId !== postId || !playback) return
			target.last = playback
			const wasPlaying = target.playing
			target.playing = report.playing
			if (!report.playing) {
				// A place moved to while paused waits, but not the end: some players
				// pause before they finish, and the end reads the Post.
				const ended = secondsLeft(playback) <= 1
				if (target.played && (wasPlaying || target.sent === null || ended))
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
