import {
    RefreshesBusy,
    siteWaitAfter,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
import { siteOf } from "../../domain/sources/site.js"
import {
    FeedSearchRefused,
    type FeedChoice,
    type FeedPages,
    type FoundFeeds,
} from "./feedPages.js"
import {
    newestFirst,
    type Post,
    PREVIEW_POSTS,
} from "../../domain/posts/post.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { InvalidSubscription } from "../../domain/subscriptions/subscription.js"
import {
    refreshSource,
    type RefreshSourceDeps,
} from "../sources/refreshSource.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface PreviewFeedInput {
    userId: string
    rawRssLink: string
    now?: Date
}

export interface PreviewPost {
    postId: string
    title: string
    link: string
    publishedAt?: Date
    contentSnippet: string
    imageUrl?: string
    archivedImage?: ArchivedImage
}

export interface PreviewFeedResult {
    rssLink: string
    title?: string
    kind?: SourceKind
    lastFetchAt?: Date
    posts: PreviewPost[]
}

/** How long a reader waits for a preview that had to find the feed first. */
const PREVIEW_BUDGET_MS = 15_000

/** The feed was found, but loading it took longer than a reader waits. */
class PreviewTooSlow extends SourceUnavailable {
    constructor() {
        super("Provider could not be reached")
    }
}

/** `work`, given up after `ms`; it still finishes and stores what it loaded. */
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new PreviewTooSlow()), Math.max(ms, 0))
    })
    try {
        return await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

function toPreview(
    rssLink: string,
    title: string | undefined,
    kind: SourceKind | undefined,
    lastFetchAt: Date | undefined,
    posts: (Post & { archivedImage?: ArchivedImage })[],
): PreviewFeedResult {
    return {
        rssLink,
        title,
        kind,
        lastFetchAt,
        posts: newestFirst(posts)
            .slice(0, PREVIEW_POSTS)
            .map((post) => ({
                postId: post.id,
                title: post.title,
                link: post.link,
                ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
                contentSnippet: post.contentSnippet,
                ...(post.imageUrl ? { imageUrl: post.imageUrl } : {}),
                ...(post.archivedImage
                    ? { archivedImage: post.archivedImage }
                    : {}),
            })),
    }
}

export type PreviewFeedDeps = RefreshSourceDeps & {
    sourceLinks: SourceLinkResolver
    /** Finds the feed when the link opens a web page instead. */
    feedPages: FeedPages
    archivedImages: ArchivedImageReader
}

/** Finds the feed behind a link; a site that asks for a wait gets it. */
async function feedsAt(
    link: string,
    deps: Pick<PreviewFeedDeps, "feedPages" | "siteWaits">,
    now: Date,
): Promise<FoundFeeds> {
    try {
        return await deps.feedPages.feedsAt(link)
    } catch (error) {
        const wait = siteWaitAfter(error, now)
        if (wait && error instanceof FeedSearchRefused)
            await deps.siteWaits.hold(siteOf(error.link), wait)
        throw error
    }
}

export async function previewFeed(
    input: PreviewFeedInput,
    deps: PreviewFeedDeps,
): Promise<PreviewFeedResult | { choices: FeedChoice[] }> {
    const userId = input.userId.trim()
    if (userId.length === 0)
        throw new InvalidSubscription("User id is required")

    const now = input.now ?? new Date()
    let rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    let source = await deps.sources.findByLink(rssLink)
    let load = () => refreshSource(rssLink, deps)
    // Whether an address nobody has read yet is a feed, only its site knows.
    if (!source || source.lastFetchAt.getTime() === 0) {
        const askedAt = performance.now()
        const found = await feedsAt(rssLink, deps, now)
        if ("choices" in found) return found
        const feeds = found.feed ? { fetch: found.feed } : deps.feeds
        const refresh = async () => {
            try {
                return await refreshSource(rssLink, { ...deps, feeds })
            } catch (error) {
                // The refusal it would have recorded had it got its turn.
                if (error instanceof RefreshesBusy && found.feed)
                    await found.feed().catch(async (refusal: unknown) => {
                        const wait = siteWaitAfter(refusal, now)
                        if (wait)
                            await deps.siteWaits.hold(siteOf(rssLink), wait)
                    })
                throw error
            }
        }
        load = refresh
        if (found.rssLink !== rssLink) {
            rssLink = found.rssLink
            source = await deps.sources.findByLink(rssLink)
            load = () =>
                within(
                    PREVIEW_BUDGET_MS - (performance.now() - askedAt),
                    refresh(),
                )
        }
    }
    if (!source || source.isStale(now)) {
        const posts = await load()
        const loaded = await deps.sources.findByLink(rssLink)
        if (!loaded)
            throw new Error("Cannot preview a feed that was not stored")
        return toPreview(
            rssLink,
            loaded.title,
            loaded.kind,
            loaded.lastFetchAt,
            posts,
        )
    }

    const { posts } = await withArchivedImages(deps.archivedImages, {
        posts: await deps.posts.listNewest(rssLink, PREVIEW_POSTS),
    })
    return toPreview(
        rssLink,
        source.title,
        source.kind,
        source.lastFetchAt,
        posts,
    )
}
