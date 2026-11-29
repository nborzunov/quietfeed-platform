import type { Playback } from "../../domain/userPosts/playback.js"
import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { LiveEventLog, LiveEvents } from "../events/liveEvents.js"
import { announceUserPostChange } from "./userPostEvents.js"

export type SaveUserPostPlaybackInput = Playback & {
    userId: string
    postId: string
}

/**
 * Saves where the reader stopped a video or podcast. Reaching about 90% reads
 * the Post, which other tabs and the unread counts hear about; an unfinished
 * position changes nothing else.
 */
export async function saveUserPostPlayback(
    input: SaveUserPostPlaybackInput,
    deps: {
        userPosts: UserPostRepository
        now: () => Date
        events?: LiveEvents
        log?: LiveEventLog
    },
): Promise<UserPost> {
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
            )
        },
    )
    if (!saved) throw new MissingUserPost(input.userId, input.postId)
    if (deps.events && saved.readState !== before)
        await announceUserPostChange(
            { events: deps.events, userPosts: deps.userPosts, log: deps.log },
            saved,
            { readChanged: true },
        )
    return saved
}
