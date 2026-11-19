import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export async function toggleCollection(
    input: { userId: string; postId: string; collection: "favorite" | "later" },
    deps: { userPosts: UserPostRepository },
) {
    const post = await deps.userPosts.find(input.userId, input.postId)
    if (!post) throw new MissingUserPost(input.userId, input.postId)
    const updated = post.toggleCollection(input.collection)
    await deps.userPosts.update(updated, input.collection)
    return updated
}
