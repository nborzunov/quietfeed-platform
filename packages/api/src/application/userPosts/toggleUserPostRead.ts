import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    readNotificationForOpenedPost,
    type NotificationReadDeps,
} from "../notifications/notificationFeed.js"
import { announceUserPostChange } from "./userPostEvents.js"

export interface ToggleUserPostReadInput {
    userId: string
    postId: string
    /** Sets this read state (idempotent, as closing an article does); without it, toggles. */
    read?: boolean
}

export async function toggleUserPostRead(
    input: ToggleUserPostReadInput,
    deps: {
        userPosts: UserPostRepository
    } & NotificationReadDeps,
): Promise<UserPost> {
    const toggled =
        input.read === undefined
            ? await deps.userPosts.toggle(input.userId, input.postId, "read")
            : await deps.userPosts.setRead(
                  input.userId,
                  input.postId,
                  input.read,
              )
    if (!toggled) throw new MissingUserPost(input.userId, input.postId)
    await announceReadChange(deps, toggled)
    return toggled
}

/**
 * A UserPost's read state changed (by the reader, or by finishing its
 * playback): reading it reads its single-Post Notification, and other tabs
 * and the unread counts hear about it.
 */
export async function announceReadChange(
    deps: { userPosts: UserPostRepository } & NotificationReadDeps,
    userPost: UserPost,
): Promise<void> {
    // Reading a Post is how the reader records opening it.
    if (userPost.readState === "read")
        await readNotificationForOpenedPost(
            deps,
            userPost.userId,
            userPost.postId,
        )
    await announceUserPostChange(deps, userPost, { readChanged: true })
}
