import type { TestContext } from "node:test"
import { feedRoutes } from "../../api/feed.js"
import { notificationRoutes } from "../../api/notifications.js"
import { searchRoutes } from "../../api/search.js"
import { pushRoutes } from "../../api/push.js"
import { settingsRoutes } from "../../api/settings.js"
import { shortcutRoutes } from "../../api/shortcuts.js"
import { muteRuleRoutes } from "../../api/muteRules.js"
import { topicRoutes } from "../../api/topics.js"
import { noArchivedImages } from "../../application/images/archivedImages.js"
import {
    announceNotifications,
    recordSourceNotifications,
} from "../../application/notifications/createNotification.js"
import { newPostsHook } from "../../application/notifications/newPostNotifications.js"
import { syncSearchIndex } from "../../application/search/syncSearchIndex.js"
import { olderPostsHook } from "../../application/sources/olderPosts.js"
import { resolveSourceLink } from "../../application/sources/resolveSourceLink.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Notification } from "../../domain/notifications/notification.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { TopicTree } from "../../domain/topics/topicTree.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { User } from "../../domain/users/user.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { createRouteTestApp } from "../support/createRouteTestApp.js"
import type { TestPostIndex } from "../support/elasticsearchContainer.js"
import { featuresOff } from "../support/featuresOff.js"
import { fetchedItems } from "../support/fetchedItems.js"
import { testStorage } from "../support/testStorage.js"
import {
    PUSH_KEY,
    READER,
    type ApiUnderTest,
    type World,
    type WorldPost,
} from "./world.js"

const FOLLOWED_SINCE = Date.parse("2026-11-01T00:00:00.000Z")

const date = (text: string | undefined) => (text ? new Date(text) : undefined)

function toPost(post: WorldPost): Post {
    return new Post({
        id: post.postId,
        rssLink: post.rssLink,
        title: post.title ?? post.postId,
        link: post.link ?? `https://posts.example/${post.postId}`,
        publishedAt: date(post.publishedAt),
        content: post.content ?? "",
        contentSnippet: post.contentSnippet ?? "",
        summary: "",
        discoveredAt: date(post.foundAt),
        lengthSeconds: post.lengthSeconds,
    })
}

/**
 * The real routes on PostgreSQL, holding `world`; only the feeds' own servers
 * are fake. With `elastic`, global search too, over the Posts at the start.
 */
export async function realApi(
    t: TestContext,
    world: World,
    elastic?: TestPostIndex,
): Promise<ApiUnderTest> {
    const posts = world.posts ?? []
    const stored = posts.filter((post) => !post.waiting)
    const subscriptions = world.subscriptions ?? []
    const now = () => new Date()
    const storage = await testStorage({
        users: [new User({ ...READER, createdAt: new Date(FOLLOWED_SINCE) })],
        notificationSettings: [
            NotificationSettings.defaults(READER.id).changeChannels({
                email: !world.emailOff,
            }),
        ],
        sources: world.sources
            .filter((source) => !source.unfetched)
            .map(
                (source) =>
                    new Source({
                        rssLink: source.rssLink,
                        title: source.title,
                        kind: source.kind,
                        lastFetchAt: date(source.lastFetchAt) ?? now(),
                        refreshState: { manualAt: source.manualAt },
                    }),
            ),
        sourceHistories: world.sources.flatMap(({ rssLink, olderPosts }) =>
            olderPosts
                ? [
                      new SourceHistory({
                          rssLink,
                          state: olderPosts,
                          pages: 0,
                          loaded: 0,
                          startedAt: now(),
                          updatedAt: now(),
                      }),
                  ]
                : [],
        ),
        posts: stored.map(toPost),
        subscriptions: subscriptions.map(
            (row, index) =>
                new Subscription({
                    userId: READER.id,
                    rssLink: row.rssLink,
                    subscribedAt:
                        date(row.subscribedAt) ??
                        new Date(FOLLOWED_SINCE + index),
                    notify: row.notify,
                    notifyEmail: row.email,
                }),
        ),
        topicTrees: [
            new TopicTree({
                userId: READER.id,
                topics: world.topics ?? [],
                subscriptions: subscriptions.map((row, index) => ({
                    rssLink: row.rssLink,
                    topicId: row.topicId ?? null,
                    position: index,
                })),
            }),
        ],
        userPosts: stored
            .map(
                (post) =>
                    new UserPost({
                        userId: READER.id,
                        postId: post.postId,
                        rssLink: post.rssLink,
                        readState: post.unread ? "unread" : "read",
                        favoriteAt: date(post.favoriteAt),
                        laterAt: date(post.laterAt),
                        playback: post.playback && {
                            ...post.playback,
                            updatedAt: now(),
                        },
                    }),
            )
            .filter((row) => !row.isDefault),
        notifications: (world.notifications ?? []).map(
            ({ notificationId, createdAt, readAt, rssLink, ...about }) =>
                new Notification({
                    id: notificationId,
                    userId: READER.id,
                    createdAt: new Date(createdAt),
                    readAt: date(readAt),
                    target:
                        "postId" in about
                            ? { type: "new_post", rssLink, ...about }
                            : { type: "new_posts_burst", rssLink, ...about },
                }),
        ),
    })

    if (elastic) {
        await elastic.reset()
        await syncSearchIndex({
            changes: storage.searchChanges,
            posts: storage.posts,
            copies: elastic.index,
            log: { warn() {} },
        })
        await elastic.index.refresh()
    }

    const events = new MemoryEventBus<EventPayloads>()
    const log = { debug() {}, info() {}, warn() {}, error() {} }
    const notify = {
        ...storage,
        events,
        log,
        now,
        emailQueue: featuresOff.emailQueue,
        pushQueue: featuresOff.pushQueue,
    }
    const deps = {
        ...storage,
        events,
        log,
        now,
        archivedImages: noArchivedImages,
        images: { request: async () => {} },
        sourceLinks: { resolve: (link: string) => resolveSourceLink(link) },
        feeds: {
            async fetch(rssLink: string) {
                const source = world.sources.find(
                    (entry) => entry.rssLink === rssLink,
                )
                if (!source) throw new Error("Nothing answers at this link")
                return {
                    title: source.title,
                    kind: source.kind,
                    fetchedAt: now(),
                    items: fetchedItems(
                        posts
                            .filter((post) => post.rssLink === rssLink)
                            .map(toPost),
                    ),
                }
            },
        },
        feedPages: featuresOff.feedPages,
        shorts: featuresOff.shorts,
        videoLengths: featuresOff.videoLengths,
        newPosts: newPostsHook({
            notify: {
                recordSourceNotifications: (input) =>
                    recordSourceNotifications(notify, input),
                announceNotifications: (records) =>
                    announceNotifications(notify, records),
            },
            userPosts: storage.userPosts,
            events,
            log,
        }),
        platformsOff: featuresOff.platformsOff,
        articleQueue: featuresOff.articleQueue,
        olderPosts: olderPostsHook({
            histories: storage.sourceHistories,
            subscriptions: storage.subscriptions,
            // Plain feeds have no older Posts to load.
            readers: { readerFor: () => undefined },
            platformsOff: featuresOff.platformsOff,
            queue: featuresOff.olderPostsQueue,
            transaction: storage.transaction,
            events,
            log,
            now,
        }),
    }
    const sessionUserId = async (token: string | undefined) =>
        token === "valid" ? READER.id : undefined
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, sessionUserId),
        notificationRoutes({ deps, sessionUserId }),
        settingsRoutes({
            pushAvailable: true,
            deps: { ...deps, settings: storage.notificationSettings },
            sessionUserId,
        }),
        shortcutRoutes({ deps: storage, sessionUserId }),
        topicRoutes({ deps, sessionUserId }),
        muteRuleRoutes({ deps, sessionUserId }),
        pushRoutes({ deps, publicKey: PUSH_KEY, sessionUserId }),
        ...(elastic
            ? [
                  searchRoutes({
                      deps: { ...deps, index: elastic.index },
                      sessionUserId,
                  }),
              ]
            : []),
    )
    return {
        async send({ method, path, query, body }) {
            const response = await app.inject({
                method: method as "GET",
                url: path,
                query,
                payload: body,
                cookies: { session: "valid" },
            })
            return { status: response.statusCode, body: response.json() }
        },
        events: () => events.published,
    }
}
