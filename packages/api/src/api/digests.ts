import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import { ownImageUrl } from "../application/images/archivedImages.js"
import {
    listDigestHistory,
    readDigest,
    type DigestGroup,
    type DigestPostState,
    type DigestReadDeps,
} from "../application/digests/readDigests.js"
import { MissingDigest, type DigestSummary } from "../domain/digests/digest.js"
import { InvalidPageCursor } from "../domain/pagination.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"
import {
    getDigestContract,
    listDigestsContract,
    type DigestSourceGroup,
    type DigestSummaryView,
    type PostItem,
} from "./contracts/index.js"

/** Same widths as the feed: Post rows use 480, Source headers 160. */
const POST_IMAGE_SIZE = 480
const SOURCE_IMAGE_SIZE = 160

export interface DigestRouteOptions {
    deps: DigestReadDeps
    sessionUserId: SessionUserId
}

function summaryView(summary: DigestSummary): DigestSummaryView {
    return {
        digestId: summary.id,
        frequency: summary.frequency,
        periodStart: summary.periodStart.toISOString(),
        periodEnd: summary.periodEnd.toISOString(),
        createdAt: summary.createdAt.toISOString(),
        postCount: summary.postCount,
    }
}

function postView(item: DigestPostState): PostItem {
    const { post } = item
    const imageUrl = ownImageUrl(post, POST_IMAGE_SIZE)
    return {
        postId: post.id,
        rssLink: post.rssLink,
        title: post.title,
        link: post.link,
        pubDate: post.pubDate,
        content: post.content,
        contentSnippet: post.contentSnippet,
        ...(imageUrl ? { imageUrl } : {}),
        read: item.read,
        ...(item.favoriteAt
            ? { favoriteAt: item.favoriteAt.toISOString() }
            : {}),
        ...(item.laterAt ? { laterAt: item.laterAt.toISOString() } : {}),
    }
}

function groupView(group: DigestGroup): DigestSourceGroup {
    const source = group.source
    const imageUrl = source ? ownImageUrl(source, SOURCE_IMAGE_SIZE) : undefined
    return {
        source: {
            rssLink: group.rssLink,
            ...(source?.title ? { feedTitle: source.title } : {}),
            ...(source?.kind ? { kind: source.kind } : {}),
            ...(imageUrl ? { imageUrl } : {}),
        },
        posts: group.posts.map(postView),
    }
}

/** `GET /digests` (history) and `GET /digests/:digestId`; session cookie only. */
export function digestRoutes(
    options: DigestRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...listDigestsContract,
            handler: async (request, reply) => {
                try {
                    const page = await listDigestHistory(
                        {
                            userId: signedInUserId(request),
                            page: {
                                cursor: request.query.cursor,
                                limit: request.query.limit,
                            },
                        },
                        deps,
                    )
                    return {
                        ok: true as const,
                        digests: page.items.map(summaryView),
                        nextCursor: page.nextCursor,
                    }
                } catch (error) {
                    if (!(error instanceof InvalidPageCursor)) throw error
                    return reply.code(400).send({
                        error: "invalid-cursor",
                        message: error.message,
                    })
                }
            },
        })

        app.route({
            ...getDigestContract,
            handler: async (request, reply) => {
                try {
                    const detail = await readDigest(
                        {
                            userId: signedInUserId(request),
                            digestId: request.params.digestId,
                        },
                        deps,
                    )
                    return {
                        ok: true as const,
                        digest: summaryView(detail.digest),
                        unreadCount: detail.unreadCount,
                        groups: detail.groups.map(groupView),
                    }
                } catch (error) {
                    if (!(error instanceof MissingDigest)) throw error
                    return reply.code(404).send({
                        error: "digest-not-found",
                        message: error.message,
                    })
                }
            },
        })
    }
}
