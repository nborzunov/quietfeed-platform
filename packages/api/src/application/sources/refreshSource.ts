import { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"

export class InvalidRssLink extends Error {
    constructor() {
        super("This link is not a valid RSS feed")
    }
}

export interface RefreshSourceDeps {
    sources: SourceRepository
    posts: PostRepository
    feeds: FeedFetcher
}

export async function refreshSource(rssLink: string, deps: RefreshSourceDeps): Promise<Post[]> {
    let fetched
    try {
        fetched = await deps.feeds.fetch(rssLink)
    } catch {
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
    }))

    const existingIds = new Set((await deps.posts.listByLink(rssLink)).map((post) => post.id))
    for (const post of posts) {
        if (existingIds.has(post.id)) {
            await deps.posts.update(post)
            continue
        }

        await deps.posts.create(post)
    }

    const existing = await deps.sources.findByLink(rssLink)
    if (existing) {
        await deps.sources.update(existing.recordFetch({
            title: fetched.title,
            fetchedAt: fetched.fetchedAt,
        }))
    } else {
        await deps.sources.create(new Source({
            rssLink,
            title: fetched.title,
            lastFetchAt: fetched.fetchedAt,
        }))
    }

    return posts
}
