import type { z } from "zod"
import { toggleCollection } from "../application/userPosts/toggleCollection.js"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyReply, FastifyRequest } from "fastify"
import rateLimit from "@fastify/rate-limit"
import { subscribeToSource } from "../application/subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../application/subscriptions/unsubscribeFromSource.js"
import { getTimeline } from "../application/timeline/getTimeline.js"
import { previewFeed } from "../application/feeds/previewFeed.js"
import { refreshPostsAndSource } from "../application/sources/refreshSource.js"
import {
    askForArticle,
    type ArticleQueue,
} from "../application/posts/fullArticle.js"
import {
    askForArticleContract,
    getPostContract,
    getTimelineContract,
    getUnreadTotalContract,
    listPostsContract,
    markListReadContract,
    markPostsUnreadContract,
    POST_LIST_PAGE_SIZE,
    previewFeedContract,
    reachListEndContract,
    refreshFeedContract,
    savePlaybackContract,
    setPostReadContract,
    subscribeContract,
    toggleCollectionContract,
    unreadAmongContract,
    unsubscribeContract,
    type postListQuery,
} from "./contracts/index.js"
import {
    listPosts,
    markListRead,
    markPostsUnread,
    openPost,
    reachListEnd,
    type PostListRequest,
    type PostListRequestScope,
} from "../application/posts/postLists.js"
import { InvalidPostList } from "../domain/posts/postList.js"
import { postSummaryView, publicationText } from "./postViews.js"
import { unreadAmong } from "../application/userPosts/unreadAmong.js"
import { toggleUserPostRead } from "../application/userPosts/toggleUserPostRead.js"
import { saveUserPostPlayback } from "../application/userPosts/saveUserPostPlayback.js"
import { NotSubscribed } from "../domain/subscriptions/subscription.js"
import { FORBIDDEN, RATE_LIMITED, SIGNED_OUT } from "./errors.js"
import { refreshStateView } from "../application/sources/refreshEvents.js"
import type { UserRepository } from "../domain/users/userRepository.js"
import type { SourceRepository } from "../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../domain/subscriptions/subscriptionRepository.js"
import type { PostRepository } from "../domain/posts/postRepository.js"
import type { UserPostRepository } from "../domain/userPosts/userPostRepository.js"
import type { TopicRepository } from "../domain/topics/topicRepository.js"
import type { ArrivalMuteDeps } from "../application/muting/muteArrivals.js"
import type { ShortsCheck } from "../application/sources/tellShorts.js"
import type { FeedFetcher } from "../application/feeds/feedFetcher.js"
import type { Transaction } from "../application/transaction.js"
import type { StoredSourceLinks } from "../application/sources/storedSourceLinks.js"
import type { FeedPages } from "../application/feeds/feedPages.js"
import type { SourceLinkResolver } from "../application/sources/resolveSourceLink.js"
import type { VideoLengths } from "../application/sources/videoLengths.js"
import type { ImageArchiveRequests } from "../application/images/imageArchive.js"
import type { NewPostsHook } from "../application/notifications/newPostNotifications.js"
import type { OlderPostsHook } from "../application/sources/olderPosts.js"
import type { PlatformHealthRepository } from "../domain/sources/platformHealthRepository.js"
import type { PlatformsOff } from "../domain/sources/platformsOff.js"
import type { NoticeLeaseRepository } from "../domain/sources/noticeLeaseRepository.js"
import type { SiteWaitRepository } from "../domain/sources/siteWaitRepository.js"
import type { SourceHistoryRepository } from "../domain/sources/sourceHistoryRepository.js"
import type { NotificationReadDeps } from "../application/notifications/notificationFeed.js"
import {
    ownImageUrl,
    type ArchivedImageReader,
} from "../application/images/archivedImages.js"

export type FeedDeps = {
    sources: SourceRepository
    subscriptions: SubscriptionRepository
    posts: PostRepository
    userPosts: UserPostRepository
    users: UserRepository
    /** Resolves a Topic's Post list. */
    topics: TopicRepository
    muteRules: ArrivalMuteDeps["muteRules"]
    shorts: ShortsCheck
    videoLengths: VideoLengths
    feeds: FeedFetcher
    transaction: Transaction
    /** Resolves a pasted link, asking its platform: preview and subscribe. */
    sourceLinks: SourceLinkResolver
    /** Finds the feeds of a pasted web page. */
    feedPages: FeedPages
    /** Resolves the link of a Source already followed; `sourceLinks` by default. */
    followedLinks?: StoredSourceLinks
    /** Queues archiving of newly ingested images; `noImageArchive` when the archive is off. */
    images: ImageArchiveRequests
    /** Ready archives for responses; `noArchivedImages` when the archive is off. */
    archivedImages: ArchivedImageReader
    /** Notifies readers of new Posts after a refresh. */
    newPosts: NewPostsHook
    /** Loads full articles in the background. */
    articleQueue: ArticleQueue
    /** Starts loading a Source's older Posts on its first Subscription. */
    olderPosts: OlderPostsHook
    noticeLeases: Pick<NoticeLeaseRepository, "find">
    siteWaits: SiteWaitRepository
    /** The platforms whose Sources are neither read nor added. */
    platformsOff: PlatformsOff
    /** Counts how refreshes end, for the operator. */
    platformHealth: Pick<PlatformHealthRepository, "record">
    /** Where each Source's older-Posts load stands, for `GET /feed`. */
    sourceHistories: Pick<SourceHistoryRepository, "statesByLinks" | "find">
} & NotificationReadDeps

type PostListQuery = z.output<typeof postListQuery>

function missing(message: string): never {
    throw new InvalidPostList(message)
}

/** Widths requested for Post thumbnails and Source artwork. */
const POST_IMAGE_SIZE = 480
const SOURCE_IMAGE_SIZE = 160

/*
 * Domain errors (invalid links, unreadable Sources, missing Posts, not
 * subscribed…) propagate to `registerErrorHandling`, which maps each one to its
 * status and `failure` code.
 */

/** How many links one reader may have asked for outside. */
const linkWindows = [
    { max: 50, timeWindow: "1 hour" },
    { max: 100, timeWindow: "12 hours" },
    { max: 150, timeWindow: "24 hours" },
] as const

type LinkLimitCheck = (
    request: FastifyRequest,
) => Promise<
    { isAllowed: true } | { isAllowed: false; isExceeded: boolean; ttl: number }
>

/** Counts a link asked for outside; over the limit, how long until the next one may be. */
async function countLink(
    request: FastifyRequest,
    checks: LinkLimitCheck[],
): Promise<number | undefined> {
    let retryInMs = 0
    for (const check of checks) {
        const result = await check(request)
        if (!result.isAllowed && result.isExceeded) {
            retryInMs = Math.max(retryInMs, result.ttl)
        }
    }
    return retryInMs > 0 ? retryInMs : undefined
}

function retryAfter(reply: FastifyReply, retryInMs: number): FastifyReply {
    const seconds = Math.max(1, Math.ceil(retryInMs / 1000))
    return reply.header("retry-after", String(seconds))
}

async function limitLinks(
    request: FastifyRequest,
    reply: FastifyReply,
    checks: LinkLimitCheck[],
) {
    const retryInMs = await countLink(request, checks)
    if (retryInMs === undefined) return
    return retryAfter(reply, retryInMs)
        .code(429)
        .send({
            error: RATE_LIMITED.error,
            retryAt: new Date(Date.now() + retryInMs).toISOString(),
        })
}

export function feedRoutes(
    deps: FeedDeps,
    sessionUserId: (token: string | undefined) => Promise<string | undefined>,
): FastifyPluginAsyncZod {
    const followedLinks: StoredSourceLinks = deps.followedLinks ?? {
        resolve: (rawRssLink) => deps.sourceLinks.resolve(rawRssLink),
    }
    return async (app) => {
        await app.register(rateLimit, { global: false })
        /** Who sent a request, from the session: never from what it says. */
        const readers = new WeakMap<FastifyRequest, string>()
        app.addHook("preHandler", async (request, reply) => {
            const userId = await sessionUserId(request.cookies.session)
            if (!userId) return reply.code(401).send(SIGNED_OUT)
            const input =
                request.method === "GET" || request.method === "DELETE"
                    ? request.query
                    : request.body
            if (
                typeof input !== "object" ||
                !input ||
                !("userId" in input) ||
                input.userId !== userId
            ) {
                return reply.code(403).send(FORBIDDEN)
            }
            readers.set(request, userId)
            reply.header("cache-control", "no-store")
        })
        const linkLimit = () =>
            linkWindows.map((window) =>
                app.createRateLimit({
                    max: window.max,
                    timeWindow: window.timeWindow,
                    keyGenerator: (request) =>
                        readers.get(request) ?? request.ip,
                }),
            )
        const previewLimit = linkLimit()
        // Apart, because every new Subscription is previewed first.
        const subscribeLimit = linkLimit()
        /**
         * The links of a route for followed Sources. One that is not stored
         * has to be asked for outside, which counts as a preview.
         */
        const linksFor = (
            request: FastifyRequest,
            reply: FastifyReply,
        ): SourceLinkResolver => ({
            resolve: (rawRssLink) =>
                followedLinks.resolve(rawRssLink, async () => {
                    const retryInMs = await countLink(request, previewLimit)
                    if (retryInMs === undefined) return
                    retryAfter(reply, retryInMs)
                    throw Object.assign(new Error("Too many links"), {
                        statusCode: 429,
                    })
                }),
        })

        app.route({
            ...refreshFeedContract,
            handler: async (request, reply) => {
                const rssLink = await linksFor(request, reply).resolve(
                    request.body.rawRssLink,
                )
                if (
                    !(await deps.subscriptions.find(
                        request.body.userId,
                        rssLink,
                    ))
                )
                    throw new NotSubscribed()
                const { source, refreshed } = await refreshPostsAndSource(
                    rssLink,
                    deps,
                    "manual",
                )
                // Within the cooldown the Source was not asked, so its older
                // Posts are not either; nor while the platform asks for a wait.
                if (refreshed && !source?.refresh.waiting(new Date()))
                    await deps.olderPosts.retry(rssLink)
                return {
                    ok: true as const,
                    lastFetchAt: source?.lastFetchAt.toISOString(),
                    refresh: source
                        ? refreshStateView(source.refresh.state)
                        : undefined,
                }
            },
        })

        app.route({
            ...unreadAmongContract,
            handler: async (request) => ({
                ok: true as const,
                unread: await unreadAmong(request.body, deps),
            }),
        })

        app.route({
            ...toggleCollectionContract,
            handler: async (request) => {
                const post = await toggleCollection(request.body, deps)
                // Saved to read later: the article is there by then.
                if (request.body.collection === "later" && post.laterAt)
                    await askForArticle(request.body, deps).catch(
                        (error: unknown) =>
                            request.log.warn(
                                { err: error },
                                "full article not asked for",
                            ),
                    )
                return {
                    ok: true as const,
                    postId: post.postId,
                    favoriteAt: post.favoriteAt?.toISOString(),
                    laterAt: post.laterAt?.toISOString(),
                }
            },
        })

        app.route({
            ...subscribeContract,
            preHandler: async (request, reply) =>
                limitLinks(request, reply, subscribeLimit),
            handler: async (request) => {
                const subscription = await subscribeToSource(request.body, deps)
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        })

        app.route({
            ...previewFeedContract,
            preHandler: async (request, reply) =>
                limitLinks(request, reply, previewLimit),
            handler: async (request) => {
                const preview = await previewFeed(request.body, deps)
                if ("choices" in preview)
                    return { ok: true as const, choices: preview.choices }
                return {
                    ok: true as const,
                    rssLink: preview.rssLink,
                    feedTitle: preview.title,
                    kind: preview.kind,
                    lastFetchAt: preview.lastFetchAt?.toISOString(),
                    posts: preview.posts.map(
                        ({ archivedImage, publishedAt, ...post }) => ({
                            ...post,
                            pubDate: publicationText(publishedAt),
                            imageUrl: ownImageUrl(
                                { imageUrl: post.imageUrl, archivedImage },
                                POST_IMAGE_SIZE,
                            ),
                        }),
                    ),
                }
            },
        })

        app.route({
            ...unsubscribeContract,
            handler: async (request, reply) => {
                const subscription = await unsubscribeFromSource(
                    {
                        userId: request.query.userId,
                        rawRssLink: request.query.rawRssLink,
                    },
                    { ...deps, sourceLinks: linksFor(request, reply) },
                )
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        })

        app.route({
            ...getTimelineContract,
            // A Subscription without its Source (MissingSource) is a data fault: 500, logged.
            handler: async (request) => {
                const feeds = await getTimeline(
                    { userId: request.query.userId },
                    deps,
                )
                return {
                    ok: true as const,
                    feeds: feeds.map((item) => ({
                        rssLink: item.rssLink,
                        feedTitle: item.title,
                        kind: item.kind,
                        imageUrl: ownImageUrl(item, SOURCE_IMAGE_SIZE),
                        lastFetchAt: item.lastFetchAt?.toISOString(),
                        refresh: item.refresh
                            ? refreshStateView(item.refresh)
                            : undefined,
                        latestPostAt: item.latestPostAt,
                        subscribedAt: item.subscribedAt,
                        postCount: item.postCount,
                        unreadCount: item.unreadCount,
                        notify: item.notify,
                        notifyEmail: item.notifyEmail,
                        notifyPush: item.notifyPush,
                        olderPosts: item.olderPosts,
                        partialHistory: item.partialHistory,
                        hideShorts: item.hideShorts,
                    })),
                }
            },
        })

        /** The list a query names, with its canonical Source link. */
        async function listOf(
            query: PostListQuery,
            links: SourceLinkResolver,
        ): Promise<PostListRequest> {
            const scope: PostListRequestScope =
                query.list === "subscription"
                    ? {
                          list: "subscription",
                          rssLink: await links.resolve(
                              query.rssLink ??
                                  missing(
                                      "A Subscription list needs its Source",
                                  ),
                          ),
                      }
                    : query.list === "topic"
                      ? {
                            list: "topic",
                            topicId:
                                query.topicId ??
                                missing("A Topic list needs its Topic"),
                        }
                      : { list: query.list }
            return {
                userId: query.userId,
                scope,
                filters: {
                    kind: query.kind,
                    search: query.search,
                    unreadOnly: query.unread,
                    favoritesOnly: query.favorites,
                    showMuted: query.muted,
                    rssLink: query.source,
                    length: query.length,
                    progress: query.progress,
                },
            }
        }

        app.route({
            ...reachListEndContract,
            handler: async (request, reply) => {
                const { userId, list, rssLink, topicId } = request.body
                const loading = await reachListEnd(
                    {
                        userId,
                        scope:
                            list === "subscription"
                                ? {
                                      list,
                                      rssLink: await linksFor(
                                          request,
                                          reply,
                                      ).resolve(
                                          rssLink ??
                                              missing(
                                                  "A Subscription list needs its Source",
                                              ),
                                      ),
                                  }
                                : {
                                      list,
                                      topicId:
                                          topicId ??
                                          missing(
                                              "A Topic list needs its Topic",
                                          ),
                                  },
                    },
                    deps,
                )
                return { ok: true as const, loading }
            },
        })

        app.route({
            ...listPostsContract,
            handler: async (request, reply) => {
                const { order, cursor, ...query } = request.query
                const page = await listPosts(
                    {
                        ...(await listOf(query, linksFor(request, reply))),
                        order,
                        page: { cursor, limit: POST_LIST_PAGE_SIZE },
                    },
                    deps,
                )
                return {
                    ok: true as const,
                    posts: page.items.map((item) =>
                        postSummaryView(item, POST_IMAGE_SIZE),
                    ),
                    nextCursor: page.nextCursor,
                    endCursor: page.endCursor,
                    ...(page.first
                        ? {
                              foundBefore: page.first.foundBefore.toISOString(),
                              count: page.first.count,
                              listCount: page.first.listCount,
                          }
                        : {}),
                }
            },
        })

        app.route({
            ...getPostContract,
            handler: async (request) => {
                const post = await openPost(request.query, deps)
                return {
                    ok: true as const,
                    post: {
                        ...postSummaryView(post, POST_IMAGE_SIZE),
                        content: post.content,
                        ...(post.audioUrl ? { audioUrl: post.audioUrl } : {}),
                        ...(post.fullArticle
                            ? { fullArticle: true as const }
                            : {}),
                    },
                }
            },
        })

        app.route({
            ...askForArticleContract,
            handler: async (request) => ({
                ok: true as const,
                article: await askForArticle(request.body, deps),
            }),
        })

        app.route({
            ...markListReadContract,
            handler: async (request, reply) => {
                const { foundBefore, favorites, ...query } = request.body
                const list = await listOf(
                    {
                        ...query,
                        unread: true,
                        favorites: favorites ?? false,
                        muted: false,
                    },
                    linksFor(request, reply),
                )
                const marked = await markListRead(
                    { ...list, foundBefore: new Date(foundBefore) },
                    deps,
                )
                return { ok: true as const, ...marked }
            },
        })

        app.route({
            ...markPostsUnreadContract,
            handler: async (request) => {
                const marked = await markPostsUnread(request.body, deps)
                return { ok: true as const, count: marked.count }
            },
        })

        app.route({
            ...getUnreadTotalContract,
            handler: async (request) => ({
                ok: true as const,
                unreadTotal: await deps.userPosts.countUnreadTotal(
                    request.query.userId,
                ),
            }),
        })

        app.route({
            ...savePlaybackContract,
            handler: async (request) => {
                const { userPost, finished } = await saveUserPostPlayback(
                    request.body,
                    deps,
                )
                const { playback } = userPost
                if (!playback) throw new Error("The saved position was lost")
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === "read",
                    finished,
                    playback: {
                        position: playback.position,
                        duration: playback.duration,
                    },
                }
            },
        })

        app.route({
            ...setPostReadContract,
            handler: async (request) => {
                const userPost = await toggleUserPostRead(request.body, deps)
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === "read",
                }
            },
        })
    }
}
