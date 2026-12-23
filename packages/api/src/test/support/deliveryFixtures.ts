import type { DeliverEmailDeps } from "../../application/delivery/deliverEmail.js"
import type {
    DeliveryLog,
    EmailDeliveryQueue,
    EmailTemplates,
    OutgoingEmail,
} from "../../application/delivery/deliveryDeps.js"
import type { NotificationDeps } from "../../application/notifications/createNotification.js"
import { unsubscribeTokens } from "../../application/notifications/unsubscribeTokens.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Digest } from "../../domain/digests/digest.js"
import { deliveryPolicy } from "../../domain/notifications/emailDelivery.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { messages as m } from "../../infrastructure/i18n/en.js"
import { User } from "../../domain/users/user.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { emailLinkBuilder } from "../../infrastructure/mail/emailLinks.js"
import { renderEmailLayout } from "../../infrastructure/mail/templates/layout.js"
import { memoryRepositories } from "./memoryRepositories.js"

export const TEST_SECRET = "test-secret-that-is-at-least-32-characters"
export const RSS_LINK = "https://example.com/feed.xml"
export const USER_ID = "u1"
/** The delivery timing rules for tests: 3 attempts, a 60 s claim lease. */
export const POLICY = deliveryPolicy({
    maxAttempts: 3,
    stuckAfterMs: 2 * 60 * 1000,
})

/**
 * One user subscribed to one Source with Notify + Email on, wired to in-memory
 * repositories, a recording mailer and queue, and simple templates. The Source
 * has the Post "p1", listed in the user's Digest "d1", for Notifications to
 * point at; `empty` leaves both out for a test that stores its own Posts.
 */
export function deliveryWorld(
    options: {
        emailEnabled?: boolean
        notifyEmail?: boolean
        digestEmail?: boolean
        empty?: boolean
    } = {},
) {
    let clock = new Date("2026-11-23T12:00:00.000Z")
    const now = () => clock
    const advance = (ms: number) => {
        clock = new Date(clock.getTime() + ms)
    }
    const settings = NotificationSettings.defaults(USER_ID)
        .changeChannels({ email: options.emailEnabled ?? true })
        .changeDigest({ enabled: true, email: options.digestEmail ?? true })
    const repositories = memoryRepositories(
        {
            users: [
                new User({
                    id: USER_ID,
                    email: "reader@example.com",
                    createdAt: clock,
                }),
            ],
            notificationSettings: [settings],
            sources: [
                new Source({
                    rssLink: RSS_LINK,
                    title: "Example Feed",
                    lastFetchAt: clock,
                }),
            ],
            subscriptions: [
                new Subscription({
                    userId: USER_ID,
                    rssLink: RSS_LINK,
                    notify: true,
                    notifyEmail: options.notifyEmail ?? true,
                }),
            ],
            ...(options.empty
                ? {}
                : {
                      posts: [
                          new Post({
                              id: "p1",
                              rssLink: RSS_LINK,
                              title: "First Post",
                              link: "https://example.com/p1",
                              content: "",
                              contentSnippet: "",
                              summary: "",
                          }),
                      ],
                      digests: [
                          new Digest({
                              id: "d1",
                              userId: USER_ID,
                              frequency: "daily",
                              periodStart: new Date("2026-11-22T12:00:00.000Z"),
                              periodEnd: clock,
                              createdAt: clock,
                              posts: [{ postId: "p1", rssLink: RSS_LINK }],
                          }),
                      ],
                  }),
        },
        now,
    )

    const sent: OutgoingEmail[] = []
    const mailer = {
        failures: 0,
        async sendEmail(email: OutgoingEmail) {
            if (mailer.failures > 0) {
                mailer.failures--
                throw new Error("provider unavailable")
            }
            sent.push(email)
        },
    }

    const enqueued: {
        deliveryId: string
        replaceFinished: boolean
        replaceFailed: boolean
    }[] = []
    const queue = {
        down: false as boolean,
        /** Deliveries whose job sits in the failed (dead-letter) set. */
        deadLettered: new Set<string>(),
        async enqueue(deliveryId, options = {}) {
            if (queue.down) throw new Error("Redis is down")
            if (queue.deadLettered.has(deliveryId) && !options.replaceFailed)
                return "dead-lettered"
            enqueued.push({
                deliveryId,
                replaceFinished: options.replaceFinished ?? false,
                replaceFailed: options.replaceFailed ?? false,
            })
            return "queued"
        },
    } satisfies EmailDeliveryQueue & {
        down: boolean
        deadLettered: Set<string>
    }

    const logs: { message: string; details: object }[] = []
    const log: DeliveryLog = {
        info: (details, message) => logs.push({ details, message }),
        warn: (details, message) => logs.push({ details, message }),
    }
    const events = new MemoryEventBus<EventPayloads>()
    const tokens = unsubscribeTokens(TEST_SECRET)

    const templates: EmailTemplates = {
        new_post: {
            async render({ subject, links }) {
                return {
                    subject: `New Post ${subject.target.postId}`,
                    html: `<p>Post ${subject.target.postId}</p><a href="${links.appUrl("/")}">View</a>`,
                    text: `Post ${subject.target.postId}`,
                }
            },
        },
        new_posts_burst: {
            async render({ subject }) {
                return {
                    subject: m.newPosts.heading(subject.target.postIds.length),
                    html: "<p>Burst</p>",
                    text: "Burst",
                }
            },
        },
        digest: {
            async render({ subject }) {
                return {
                    subject: `Digest ${subject.digestId}`,
                    html: "<p>Digest</p>",
                    text: "Digest",
                }
            },
        },
    }

    const notificationDeps: NotificationDeps = {
        ...repositories,
        events,
        emailQueue: queue,
        log,
        now,
    }
    const deliverDeps: DeliverEmailDeps = {
        ...repositories,
        mailer,
        templates,
        layout: renderEmailLayout,
        links: emailLinkBuilder({
            webOrigin: "https://reader.example",
            apiOrigin: "https://api.example",
            sign: tokens.sign,
            now,
        }),
        policy: POLICY,
        now,
    }
    return {
        repositories,
        notificationDeps,
        deliverDeps,
        sent,
        mailer,
        queue,
        enqueued,
        events,
        logs,
        log,
        tokens,
        now,
        advance,
    }
}
