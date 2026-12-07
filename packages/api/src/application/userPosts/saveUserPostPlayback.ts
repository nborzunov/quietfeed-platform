import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { Playback } from "../../domain/userPosts/playback.js"
import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { NotificationReadDeps } from "../notifications/notificationFeed.js"
import { announceReadChange } from "./toggleUserPostRead.js"

export type SaveUserPostPlaybackInput = Playback & {
    userId: string
    postId: string
}

/**
 * Saves where the reader stopped a video or podcast. Reaching about 90% reads
 * the Post, as `m` would (its Notification too, and other tabs and the unread
 * counts hear about it); an unfinished position changes nothing else.
 */
export async function saveUserPostPlayback(
    input: SaveUserPostPlaybackInput,
    deps: {
        userPosts: UserPostRepository
        sources: Pick<SourceRepository, "findByLink">
        now: () => Date
    } & Partial<Omit<NotificationReadDeps, "now">>,
): Promise<{ userPost: UserPost; finished: boolean }> {
    const found = await deps.userPosts.find(input.userId, input.postId)
    if (!found) throw new MissingUserPost(input.userId, input.postId)
    const kind = (await deps.sources.findByLink(found.rssLink))?.kind
    const at = deps.now()
    let before: UserPost["readState"] | undefined
    const saved = await deps.userPosts.savePlayback(
        input.userId,
        input.postId,
        (current) => {
            before = current.readState
            return current.recordPlayback(
                { position: input.position, duration: input.duration },
                at,
                kind,
            )
        },
    )
    if (!saved) throw new MissingUserPost(input.userId, input.postId)
    // Only finishing playback changes the read state here: unread to read.
    const finished = saved.readState !== before
    if (finished) await announceReadChange(deps, saved)
    return { userPost: saved, finished }
}
