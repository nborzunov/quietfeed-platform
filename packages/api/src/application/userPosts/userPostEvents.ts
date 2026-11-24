import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    bestEffort,
    publishPostUnreadCounts,
    type LiveEventLog,
    type LiveEvents,
} from "../events/liveEvents.js"

export interface UserPostEventDeps {
    events: LiveEvents
    userPosts: Pick<
        UserPostRepository,
        "countUnreadTotal" | "countUnreadByLinks"
    >
    log?: LiveEventLog
}

/**
 * After a read, Favorite or Later change: `userPost.changed` for the user's other
 * tabs and devices, and, when read state changed, the new Post unread counts.
 * Never throws (`bestEffort`).
 */
export async function announceUserPostChange(
    deps: UserPostEventDeps,
    userPost: UserPost,
    change: { readChanged: boolean },
): Promise<void> {
    await bestEffort(
        deps.log,
        "user post events failed",
        async () => {
            await deps.events.publish("userPost.changed", {
                userId: userPost.userId,
                postId: userPost.postId,
                rssLink: userPost.rssLink,
                read: userPost.readState === "read",
                favoriteAt: userPost.favoriteAt?.toISOString() ?? null,
                laterAt: userPost.laterAt?.toISOString() ?? null,
            })
            if (change.readChanged)
                await publishPostUnreadCounts(
                    deps,
                    userPost.userId,
                    userPost.rssLink,
                )
        },
        { userId: userPost.userId, postId: userPost.postId },
    )
}
