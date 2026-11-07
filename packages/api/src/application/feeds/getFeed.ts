import type { PostRepository } from "../../domain/posts/postRepository.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import { MissingSource } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export interface GetFeedInput {
    userId: string
    rawRssLink: string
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
        subscriptions: SubscriptionRepository
        sources: SourceRepository
    },
): Promise<FeedItem[]> {
    const rssLink = await canonicalizeRssLink(input.rawRssLink)
    const subscription = await deps.subscriptions.find(input.userId, rssLink)
    if (!subscription) throw new NotSubscribed()

    const source = await deps.sources.findByLink(rssLink)
    if (!source) throw new MissingSource(rssLink, input.userId)

    const userPosts = await deps.userPosts.listByUserAndLink(input.userId, rssLink)
    const posts = await deps.posts.listByIds(userPosts.map((userPost) => userPost.postId))
    const postsById = new Map(posts.map((post) => [post.id, post]))

    return userPosts.map((userPost) => ({
        postId: userPost.postId,
        rssLink: userPost.rssLink,
        title: postsById.get(userPost.postId)?.title,
        read: userPost.readState === "read",
    }))
}