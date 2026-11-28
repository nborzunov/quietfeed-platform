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
    userPosts: Pick<UserPostRepository, "unreadByUsersForSource">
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
                    [userPost.userId],
                    userPost.rssLink,
                )
        },
        { userId: userPost.userId, postId: userPost.postId },
    )
}

/**
 * After Mark all as read or its Undo: `userPosts.readChanged` for the user's
 * other tabs and devices, then one `unread.changed` with the new count of every
 * Source that changed and the total. Never throws (`bestEffort`).
 */
export async function announceReadChanges(
    deps: {
        events: LiveEvents
        userPosts: Pick<
            UserPostRepository,
            "countUnreadByLinks" | "countUnreadTotal"
        >
        log?: LiveEventLog
    },
    userId: string,
    changed: UserPost[],
): Promise<void> {
    const [first] = changed
    if (!first) return
    await bestEffort(
        deps.log,
        "user post read events failed",
        async () => {
            const links = [...new Set(changed.map((row) => row.rssLink))]
            await deps.events.publish("userPosts.readChanged", {
                userId,
                read: first.readState === "read",
                rssLinks: links,
                count: changed.length,
            })
            const [counts, unreadTotal] = await Promise.all([
                deps.userPosts.countUnreadByLinks(userId, links),
                deps.userPosts.countUnreadTotal(userId),
            ])
            await deps.events.publish("unread.changed", {
                userId,
                kind: "posts",
                unreadTotal,
                sources: links.map((rssLink) => ({
                    rssLink,
                    unreadCount: counts.get(rssLink) ?? 0,
                })),
            })
        },
        { userId },
    )
}
