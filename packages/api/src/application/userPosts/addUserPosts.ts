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
    const userPosts = input.posts.flatMap((post) => input.userIds.map((userId) => new UserPost({
        userId,
        postId: post.id,
        rssLink: post.rssLink,
        readState: input.readState,
    })))
    await deps.userPosts.addMissing(userPosts)
}
