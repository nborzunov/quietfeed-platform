import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    markPostNotificationRead,
    type NotificationReadDeps,
} from "../notifications/notificationFeed.js"
import { announceUserPostChange } from "./userPostEvents.js"

export interface ToggleUserPostReadInput {
    userId: string
    postId: string
}

export async function toggleUserPostRead(
    input: ToggleUserPostReadInput,
    deps: {
        userPosts: UserPostRepository
    } & Partial<NotificationReadDeps>,
): Promise<UserPost> {
    const userPost = await deps.userPosts.find(input.userId, input.postId)
    if (!userPost) throw new MissingUserPost(input.userId, input.postId)

    const toggled = userPost.toggleRead()
    await deps.userPosts.update(toggled)
    // Reading a Post is how the reader records opening it.
    if (
        toggled.readState === "read" &&
        deps.notifications &&
        deps.events &&
        deps.now
    )
        await markPostNotificationRead(
            {
                notifications: deps.notifications,
                events: deps.events,
                now: deps.now,
                log: deps.log,
            },
            input.userId,
            input.postId,
        )
    if (deps.events)
        await announceUserPostChange(
            { events: deps.events, userPosts: deps.userPosts, log: deps.log },
            toggled,
            { readChanged: true },
        )
    return toggled
}
