import type { DeliverEmailDeps } from "../../application/delivery/deliverEmail.js"
import type {
    DeliveryLog,
    EmailDeliveryQueue,
    EmailTemplates,
    OutgoingEmail,
} from "../../application/delivery/deliveryDeps.js"
import type { NotificationDeps } from "../../application/notifications/createNotification.js"
import type { PushQueue } from "../../application/push/pushDelivery.js"
import { unsubscribeTokens } from "../../application/notifications/unsubscribeTokens.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Digest } from "../../domain/digests/digest.js"
import {
    deliveryPolicy,
    type DeliveryPolicy,
} from "../../domain/notifications/emailDelivery.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { messages as m } from "../../infrastructure/i18n/en.js"
import { User } from "../../domain/users/user.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { emailLinkBuilder } from "../../infrastructure/mail/emailLinks.js"
import { renderEmailLayout } from "../../infrastructure/mail/templates/layout.js"
import {
    bullmqEmailDeliveryQueue,
    type EmailDeliveryJobData,
} from "../../infrastructure/delivery/bullmqEmailQueue.js"
import { registerDeliveryJobs } from "../../infrastructure/delivery/deliveryJobs.js"
import { featuresOff } from "./featuresOff.js"
import {
    quietLog,
    testQueues,
    withOutages,
    type TestQueues,
} from "./testQueues.js"
import { testStorage } from "./testStorage.js"

export const TEST_SECRET = "test-secret-that-is-at-least-32-characters"
export const RSS_LINK = "https://example.com/feed.xml"
export const USER_ID = "u1"
/** The delivery timing rules for tests: 3 attempts, a 60 s claim lease. */
export const POLICY = deliveryPolicy({
    maxAttempts: 3,
    stuckAfterMs: 2 * 60 * 1000,
})

/**
 * One user subscribed to one Source with Notify + Email on, wired to a
 * recording mailer and simple templates. The Source has the Post "p1", listed in the user's Digest "d1", for Notifications to
 * point at; `empty` leaves both out for a test that stores its own Posts.
 */
export async function deliveryWorld(
    options: {
        emailEnabled?: boolean
        notifyEmail?: boolean
        digestEmail?: boolean
        empty?: boolean
        /** Without one, emails are not queued: `emailWorld` has the real queue. */
        emailQueue?: EmailDeliveryQueue
        /** Without one, pushes are not queued: `pushWorld` has the real queue. */
        pushQueue?: PushQueue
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
    const repositories = await testStorage(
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
        emailQueue: options.emailQueue ?? featuresOff.emailQueue,
        pushQueue: options.pushQueue ?? featuresOff.pushQueue,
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
        events,
        logs,
        log,
        tokens,
        now,
        advance,
    }
}

/** Deliveries whose email job waits to run, the next one first. */
export async function waitingEmails(queues: TestQueues): Promise<string[]> {
    const jobs = await queues.waiting<EmailDeliveryJobData>("email")
    return jobs.map((job) => job.data.deliveryId)
}

/** `deliveryWorld` with the real email queue. */
export async function emailWorld(
    options: Omit<Parameters<typeof deliveryWorld>[0], "emailQueue"> = {},
) {
    const queues = await testQueues()
    const { queue, redis } = withOutages(bullmqEmailDeliveryQueue(queues.jobs))
    const world = await deliveryWorld({ ...options, emailQueue: queue })
    return {
        ...world,
        queue,
        redis,
        queues,
        enqueued: () => waitingEmails(queues),
        /** Runs every queued job, retries included, with the app's handlers. */
        sendQueued: (policy: DeliveryPolicy = POLICY) =>
            queues.work((jobs) =>
                registerDeliveryJobs(jobs, {
                    ...world.deliverDeps,
                    policy,
                    emailQueue: queue,
                    log: quietLog,
                }),
            ),
    }
}
