import type { Post } from "../../domain/posts/post.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export async function addUserPosts(
    input: {
        userIds: string[]
        posts: Post[]
        readState: "read" | "unread"
    },
    deps: {
        userPosts: UserPostRepository
    },
): Promise<void> {
    for (const post of input.posts) {
        for (const userId of input.userIds) {
            const alreadyThere = await deps.userPosts.find(userId, post.id)
            if (alreadyThere) continue

            await deps.userPosts.create(new UserPost({
                userId,
                postId: post.id,
                rssLink: post.rssLink,
                readState: input.readState,
            }))
        }
    }
}
