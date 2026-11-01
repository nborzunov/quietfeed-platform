import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export interface GetFeedInput {
    userId: string
    rssLink: string
}

export interface FeedItem {
    postId: string
    rssLink: string
    title?: string
    read: boolean
}

export async function getFeed(
    input: GetFeedInput,
    deps: {
        userPosts: UserPostRepository
        posts: PostRepository
    },
): Promise<FeedItem[]> {
    const userPosts = await deps.userPosts.listByUserAndLink(input.userId, input.rssLink)
    const posts = await deps.posts.listByLink(input.rssLink)
    const postsById = new Map(posts.map((post) => [post.id, post]))

    return userPosts.map((userPost) => ({
        postId: userPost.postId,
        rssLink: userPost.rssLink,
        title: postsById.get(userPost.postId)?.title,
        read: userPost.readState === "read",
    }))
}