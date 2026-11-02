import { MissingUserPost, type UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export interface ToggleUserPostReadInput {
    userId: string
    postId: string
}

export async function toggleUserPostRead(
    input: ToggleUserPostReadInput,
    deps: {
        userPosts: UserPostRepository
    },
): Promise<UserPost> {
    const userPost = await deps.userPosts.find(input.userId, input.postId)
    if (!userPost) throw new MissingUserPost(input.userId, input.postId)

    const toggled = userPost.toggleRead()
    await deps.userPosts.update(toggled)
    return toggled
}
