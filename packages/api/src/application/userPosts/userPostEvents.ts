import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export interface UserPostEventDeps {
    events: Pick<EventBus<EventPayloads>, "publish">
    userPosts: Pick<
        UserPostRepository,
        "countUnreadTotal" | "countUnreadByLinks"
    >
}

/**
 * After a read, Favorite or Later change: `userPost.changed` for the user's other
 * tabs and devices, and, when read state changed, the new Post unread counts.
 * Never throws; live events are best effort and clients also poll.
 */
export async function announceUserPostChange(
    deps: UserPostEventDeps,
    userPost: UserPost,
    change: { readChanged: boolean },
): Promise<void> {
    try {
        await deps.events.publish("userPost.changed", {
            userId: userPost.userId,
            postId: userPost.postId,
            rssLink: userPost.rssLink,
            read: userPost.readState === "read",
            favoriteAt: userPost.favoriteAt?.toISOString() ?? null,
            laterAt: userPost.laterAt?.toISOString() ?? null,
        })
        if (!change.readChanged) return
        const [unreadTotal, bySource] = await Promise.all([
            deps.userPosts.countUnreadTotal(userPost.userId),
            deps.userPosts.countUnreadByLinks(userPost.userId, [
                userPost.rssLink,
            ]),
        ])
        await deps.events.publish("unread.changed", {
            userId: userPost.userId,
            kind: "posts",
            unreadTotal,
            sources: [
                {
                    rssLink: userPost.rssLink,
                    unreadCount: bySource.get(userPost.rssLink) ?? 0,
                },
            ],
        })
    } catch {
        // Best effort: clients refetch on reconnect and poll while the stream is down.
    }
}
