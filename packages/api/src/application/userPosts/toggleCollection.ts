import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    announceUserPostChange,
    type UserPostEventDeps,
} from "./userPostEvents.js"

export async function toggleCollection(
    input: { userId: string; postId: string; collection: "favorite" | "later" },
    deps: { userPosts: UserPostRepository } & Partial<
        Pick<UserPostEventDeps, "events" | "log">
    >,
) {
    const updated = await deps.userPosts.toggle(
        input.userId,
        input.postId,
        input.collection,
    )
    if (!updated) throw new MissingUserPost(input.userId, input.postId)
    if (deps.events)
        await announceUserPostChange(
            { events: deps.events, userPosts: deps.userPosts, log: deps.log },
            updated,
            { readChanged: false },
        )
    return updated
}
