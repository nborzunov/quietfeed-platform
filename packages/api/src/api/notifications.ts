import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import { ownImageUrl } from "../application/images/archivedImages.js"
import {
    listNotificationFeed,
    markAllNotificationsRead,
    markNotificationRead,
    markPostNotificationRead,
    unreadNotificationCount,
    type FeedSource,
    type NotificationFeedDeps,
    type NotificationFeedEntry,
} from "../application/notifications/notificationFeed.js"
import { MissingNotification } from "../domain/notifications/notification.js"
import { InvalidPageCursor } from "../domain/pagination.js"
import { SESSION_COOKIE, SIGNED_OUT } from "./auth.js"
import {
    getUnreadNotificationCountContract,
    listNotificationsContract,
    markAllNotificationsReadContract,
    markNotificationReadContract,
    markPostNotificationReadContract,
    type NotificationItem,
    type SourceRef,
} from "./contracts/index.js"

export interface NotificationRouteOptions {
    deps: NotificationFeedDeps
    sessionUserId: (token: string | undefined) => Promise<string | undefined>
}

declare module "fastify" {
    interface FastifyRequest {
        notificationUserId?: string
    }
}

/** Widths requested for Post thumbnails and Source artwork, as in the feed routes. */
const POST_IMAGE_SIZE = 480
const SOURCE_IMAGE_SIZE = 160

function sourceRef(source: FeedSource): SourceRef {
    return {
        rssLink: source.rssLink,
        feedTitle: source.title,
        kind: source.kind,
        imageUrl: ownImageUrl(source, SOURCE_IMAGE_SIZE),
    }
}

function item(entry: NotificationFeedEntry): NotificationItem {
    const { notification } = entry
    const base = {
        notificationId: notification.id,
        createdAt: notification.createdAt.toISOString(),
        readAt: notification.readAt?.toISOString() ?? null,
    }
    if (entry.type === "new_post")
        return {
            ...base,
            type: "new_post",
            post: {
                postId: entry.post.id,
                title: entry.post.title,
                link: entry.post.link,
                imageUrl: ownImageUrl(entry.post, POST_IMAGE_SIZE),
            },
            source: sourceRef(entry.source),
        }
    if (entry.type === "new_posts_burst")
        return {
            ...base,
            type: "new_posts_burst",
            source: sourceRef(entry.source),
            postCount: entry.postCount,
        }
    const target = notification.target
    return {
        ...base,
        type: "digest",
        digest: {
            digestId: entry.digest.id,
            frequency: entry.digest.frequency,
            periodStart: entry.digest.periodStart.toISOString(),
            periodEnd: entry.digest.periodEnd.toISOString(),
            // The notification keeps the snapshot it was created with.
            postCount:
                target.type === "digest"
                    ? target.postCount
                    : entry.digest.postCount,
            titles: target.type === "digest" ? target.titles : [],
        },
    }
}

/** The in-app notification feed for the signed-in user (session cookie). */
export function notificationRoutes(
    options: NotificationRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", async (request, reply) => {
            reply.header("cache-control", "no-store")
            const userId = await options.sessionUserId(
                request.cookies[SESSION_COOKIE],
            )
            if (!userId) return reply.code(401).send(SIGNED_OUT)
            request.notificationUserId = userId
        })

        app.route({
            ...listNotificationsContract,
            handler: async (request, reply) => {
                try {
                    const page = await listNotificationFeed(
                        deps,
                        request.notificationUserId!,
                        request.query,
                    )
                    return {
                        ok: true as const,
                        notifications: page.items.map(item),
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
            ...getUnreadNotificationCountContract,
            handler: async (request) => ({
                ok: true as const,
                unreadCount: await unreadNotificationCount(
                    deps,
                    request.notificationUserId!,
                ),
            }),
        })

        app.route({
            ...markAllNotificationsReadContract,
            handler: async (request) => ({
                ok: true as const,
                marked: await markAllNotificationsRead(
                    deps,
                    request.notificationUserId!,
                ),
                unreadCount: 0 as const,
            }),
        })

        app.route({
            ...markPostNotificationReadContract,
            handler: async (request) => {
                const userId = request.notificationUserId!
                const marked = await markPostNotificationRead(
                    deps,
                    userId,
                    request.body.postId,
                )
                return {
                    ok: true as const,
                    marked,
                    unreadCount: await unreadNotificationCount(deps, userId),
                }
            },
        })

        app.route({
            ...markNotificationReadContract,
            handler: async (request, reply) => {
                try {
                    const { notification, unreadCount } =
                        await markNotificationRead(
                            deps,
                            request.notificationUserId!,
                            request.params.notificationId,
                        )
                    return {
                        ok: true as const,
                        notificationId: notification.id,
                        readAt: notification.readAt!.toISOString(),
                        unreadCount,
                    }
                } catch (error) {
                    if (!(error instanceof MissingNotification)) throw error
                    return reply.code(404).send({
                        error: "notification-not-found",
                        message: error.message,
                    })
                }
            },
        })
    }
}
