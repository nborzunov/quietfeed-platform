import type { Attachment } from 'svelte/attachments'
import type { createPlaybackSession, PlayerControls } from './playback.ts'

/**
 * Connects a page's embedded player to its playback session: whether the
 * player keys work now, and saving the position when the page is hidden or
 * closed.
 */
export function createPagePlayer(
	playback: Pick<ReturnType<typeof createPlaybackSession>, 'attach' | 'flush'>,
) {
	let keys = $state(false)
	const track: Attachment = () => {
		const flush = () => {
			if (document.visibilityState === 'hidden') playback.flush()
		}
		window.addEventListener('pagehide', playback.flush)
		document.addEventListener('visibilitychange', flush)
		return () => {
			window.removeEventListener('pagehide', playback.flush)
			document.removeEventListener('visibilitychange', flush)
		}
	}
	return {
		/** The player's API answered, so the reader shows the player keys. */
		get keys() {
			return keys
		},
		attach(controls: PlayerControls, postId: string) {
			const release = playback.attach(controls, postId)
			if (!release) return () => {}
			keys = true
			return () => {
				release()
				keys = false
			}
		},
		track,
	}
}
