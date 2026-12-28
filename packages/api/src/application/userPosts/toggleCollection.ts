import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    announceUserPostChange,
    type UserPostEventDeps,
} from "./userPostEvents.js"

export async function toggleCollection(
    input: { userId: string; postId: string; collection: "favorite" | "later" },
    deps: { userPosts: UserPostRepository } & Pick<
        UserPostEventDeps,
        "events" | "log"
    >,
) {
    const updated = await deps.userPosts.toggle(
        input.userId,
        input.postId,
        input.collection,
    )
    if (!updated) throw new MissingUserPost(input.userId, input.postId)
    await announceUserPostChange(deps, updated, { readChanged: false })
    return updated
}
