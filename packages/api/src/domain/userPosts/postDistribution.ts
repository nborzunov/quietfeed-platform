import type { Post } from "../posts/post.js"
import type { Subscription } from "../subscriptions/subscription.js"
import { UserPost } from "./userPost.js"

/** First subscriptions and gaps on resubscription both start caught up. */
export const readStateOnSubscribe: UserPost["readState"] = "read"

/** Newly discovered Posts are unread for everyone already following the Source. */
export function postsForSubscribers(
    subscribers: readonly Subscription[],
    posts: readonly Post[],
): UserPost[] {
    return distribute(
        subscribers.map((subscription) => subscription.userId),
        posts,
        "unread",
    )
}

function distribute(
    userIds: readonly string[],
    posts: readonly Post[],
    readState: "read" | "unread",
): UserPost[] {
    return posts.flatMap((post) =>
        userIds.map(
            (userId) =>
                new UserPost({
                    userId,
                    postId: post.id,
                    rssLink: post.rssLink,
                    readState,
                }),
        ),
    )
}
