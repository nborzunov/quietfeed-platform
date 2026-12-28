/*
 * Playback progress of a video or podcast Post: the rules for showing it,
 * resuming from it and reading a Post when it is about finished. This file has
 * no imports: the web client runs the same rules (`packages/web/src/lib/reader/
 * playback.ts`), and `rules.shared.test.ts` keeps it import-free.
 */

/** Where the reader stopped and how long the Post is, in whole seconds. */
export type Playback = { position: number; duration: number }

/** About 90% played: the Post is finished and becomes read. */
export const PLAYBACK_READ_RATIO = 0.9

/** Only videos and podcasts play: articles never keep a position or show progress. */
export function keepsPlayback(kind: string | undefined): boolean {
    return kind === "video" || kind === "podcast"
}

/** The share of the Post played, from 0 to 1. */
export function playbackProgress(playback: Playback | undefined): number {
    if (!playback || playback.duration <= 0) return 0
    return Math.min(1, Math.max(0, playback.position / playback.duration))
}

/** Started and not finished: a Post row shows its progress. */
export function showsPlaybackProgress(playback: Playback | undefined): boolean {
    const progress = playbackProgress(playback)
    return progress > 0 && progress < PLAYBACK_READ_RATIO
}

/** How far a video or episode is; undefined for a Post that does not play. */
export function playbackState(
    kind: string | undefined,
    playback: Playback | undefined,
): "not-started" | "in-progress" | "finished" | undefined {
    if (!keepsPlayback(kind)) return undefined
    if (showsPlaybackProgress(playback)) return "in-progress"
    return playbackProgress(playback) > 0 ? "finished" : "not-started"
}

/**
 * The new position crosses about 90%: the Post becomes read. Positions already
 * past it do not finish it again, so a finished Post marked unread with `m`
 * stays unread while it plays on.
 */
export function finishesPlayback(
    before: Playback | undefined,
    after: Playback,
): boolean {
    return (
        playbackProgress(before) < PLAYBACK_READ_RATIO &&
        playbackProgress(after) >= PLAYBACK_READ_RATIO
    )
}

/** Where opening the Post continues: the saved position, or the start once it was finished. */
export function resumePosition(playback: Playback | undefined): number {
    return playback && showsPlaybackProgress(playback) ? playback.position : 0
}

export function secondsLeft(playback: Playback): number {
    return Math.max(0, playback.duration - playback.position)
}

/** A player's report as whole seconds within the duration; null when it is no position. */
export function toPlayback(
    position: number,
    duration: number,
): Playback | null {
    if (!Number.isFinite(position) || !Number.isFinite(duration)) return null
    const seconds = Math.round(duration)
    if (position < 0 || seconds <= 0) return null
    return {
        position: Math.min(Math.round(position), seconds),
        duration: seconds,
    }
}
