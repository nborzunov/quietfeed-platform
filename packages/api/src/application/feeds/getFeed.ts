import { newestFirst } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { resolveSourceLink } from "../sources/resolveSourceLink.js"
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
    pubDate: string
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
    const rssLink = await resolveSourceLink(input.rawRssLink)
    const subscription = await deps.subscriptions.find(input.userId, rssLink)
    if (!subscription) throw new NotSubscribed()

    const source = await deps.sources.findByLink(rssLink)
    if (!source) throw new MissingSource(rssLink, input.userId)

    const userPosts = await deps.userPosts.listByUserAndLink(input.userId, rssLink)
    const posts = await deps.posts.listByIds(userPosts.map((userPost) => userPost.postId))
    const postsById = new Map(posts.map((post) => [post.id, post]))
    const ordered = newestFirst(userPosts.map((userPost) => ({
        id: userPost.postId,
        pubDate: postsById.get(userPost.postId)?.pubDate ?? "",
        rssLink: userPost.rssLink,
        title: postsById.get(userPost.postId)?.title,
        read: userPost.readState === "read",
    })))

    return ordered.map((item) => ({
        postId: item.id,
        rssLink: item.rssLink,
        title: item.title,
        pubDate: item.pubDate,
        read: item.read,
    }))
}