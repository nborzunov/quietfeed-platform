import { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { Source, UnreadableSpotifyShow, UnreadableYouTubeChannel } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { postsForSubscribers } from "../../domain/userPosts/postDistribution.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import type { Transaction } from "../transaction.js"

export class InvalidRssLink extends Error {
    constructor() {
        super("This link is not a valid RSS feed")
    }
}

export interface RefreshSourceDeps {
    sources: SourceRepository
    posts: PostRepository
    subscriptions: SubscriptionRepository
    userPosts: UserPostRepository
    feeds: FeedFetcher
    transaction: Transaction
}

export async function refreshSource(rssLink: string, deps: RefreshSourceDeps): Promise<Post[]> {
    const existing = await deps.sources.findByLink(rssLink)
    let fetched
    try {
        fetched = await deps.feeds.fetch(rssLink, { existingSourceImageUrl: existing?.imageUrl })
    } catch (error) {
        if (error instanceof UnreadableYouTubeChannel || error instanceof UnreadableSpotifyShow) throw error
        throw new InvalidRssLink()
    }

    const posts = fetched.items.map((item) => new Post({
        id: item.id,
        rssLink,
        title: item.title,
        link: item.link,
        pubDate: item.pubDate,
        content: item.content,
        contentSnippet: item.contentSnippet,
        summary: item.summary,
        imageUrl: item.imageUrl,
    }))

    await deps.transaction(async () => {
        if (existing) {
            await deps.sources.save(existing.recordFetch({
                title: fetched.title,
                kind: fetched.kind,
                // Replace legacy post-derived thumbnails; missing source artwork clears the old value.
                imageUrl: fetched.imageUrl ?? null,
                fetchedAt: fetched.fetchedAt,
            }))
        } else {
            await deps.sources.save(new Source({
                rssLink,
                title: fetched.title,
                kind: fetched.kind,
                imageUrl: fetched.imageUrl,
                lastFetchAt: fetched.fetchedAt,
            }))
        }
        await deps.posts.saveAll(posts)
        const subscribers = await deps.subscriptions.listByLink(rssLink)
        await deps.userPosts.addMissing(postsForSubscribers(subscribers, posts))
    })

    return posts
}
