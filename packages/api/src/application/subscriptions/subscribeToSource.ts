import { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher, FetchedFeed } from "../feeds/feedFetcher.js"

export const FRESH_FOR_MS = 15 * 60 * 1000

export class AlreadySubscribed extends Error {
    constructor() {
        super('user already has this rssLink stored')
    }
}

export class InvalidRssLink extends Error {
    constructor() {
        super('RssLink is not a valid RSS feed')
    }
}

export interface SubscribeToSourceInput {
    rssLink: string
    userId: string
}

export async function subscribeToSource(
    input: SubscribeToSourceInput,
    deps: {
        sources: SourceRepository
        subscriptions: SubscriptionRepository
        posts: PostRepository
        userPosts: UserPostRepository
        feeds: FeedFetcher
    },
): Promise<Subscription> {
    const existing = await deps.subscriptions.find(input.userId, input.rssLink)
    if (existing) {
        throw new AlreadySubscribed()
    }

    let source = await deps.sources.findByLink(input.rssLink)
    let posts: Post[]

    if (!source || source.isStale(new Date())) {
        let fetched: FetchedFeed
        try {
            fetched = await deps.feeds.fetch(input.rssLink)
        } catch {
            throw new InvalidRssLink()
        }

        posts = fetched.items.map((item) => {
            const post = new Post({
                id: item.id,
                rssLink: input.rssLink,
                title: item.title,
                link: item.link,
                pubDate: item.pubDate,
                content: item.content,
                contentSnippet: item.contentSnippet,
                summary: item.summary,
            })

            return post
        })
        for (const post of posts) {
            await deps.posts.save(post)
        }

        source = source
    ? source.recordFetch({ title: fetched.title, fetchedAt: fetched.fetchedAt })
    : new Source({
        rssLink: input.rssLink,
        title: fetched.title,
        lastFetchAt: fetched.fetchedAt,
    })
        await deps.sources.save(source)
    } else {
        posts = await deps.posts.listByLink(input.rssLink)
    }

    for (const post of posts) {
        const alreadyThere = await deps.userPosts.find(input.userId, post.id)
        if (alreadyThere) continue

        const userPost = new UserPost({
            userId: input.userId,
            postId: post.id,
            rssLink: post.rssLink,
        })
        await deps.userPosts.save(userPost)
    }

    const subscription = new Subscription({
        userId: input.userId,
        rssLink: input.rssLink,
    })
    await deps.subscriptions.save(subscription)
    return subscription
}