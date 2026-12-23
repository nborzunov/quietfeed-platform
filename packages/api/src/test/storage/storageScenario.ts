import { randomUUID } from "node:crypto"
import { test } from "node:test"
import type { Transaction } from "../../application/transaction.js"
import { Post } from "../../domain/posts/post.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import { Source } from "../../domain/sources/source.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { User } from "../../domain/users/user.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import * as schema from "../../infrastructure/db/schema.js"
import { PostgresDigestRepository } from "../../infrastructure/digests/postgresDigestRepository.js"
import { PostgresEmailDeliveryRepository } from "../../infrastructure/notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../../infrastructure/notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../../infrastructure/notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../../infrastructure/posts/postgresPostRepository.js"
import { PostgresShortcutSettingsRepository } from "../../infrastructure/shortcuts/postgresShortcutSettingsRepository.js"
import { PostgresSourceHistoryRepository } from "../../infrastructure/sources/postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "../../infrastructure/sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { PostgresTopicRepository } from "../../infrastructure/topics/postgresTopicRepository.js"
import { PostgresUserPostRepository } from "../../infrastructure/userPosts/postgresUserPostRepository.js"
import { PostgresUserRepository } from "../../infrastructure/users/postgresUserRepository.js"
import { memoryRepositories } from "../support/memoryRepositories.js"
import { postgresTestDatabase } from "../support/postgresTestDatabase.js"

/** The storage a scenario runs on: the repository interfaces, nothing of an adapter. */
export type Storage = {
    sources: SourceRepository
    posts: PostRepository
    subscriptions: SubscriptionRepository
    userPosts: UserPostRepository
    users: UserRepository
    notificationSettings: NotificationSettingsRepository
    shortcuts: ShortcutSettingsRepository
    topics: TopicRepository
    notifications: NotificationRepository
    digests: DigestRepository
    emailDeliveries: EmailDeliveryRepository
    sourceHistories: SourceHistoryRepository
    transaction: Transaction
}

/**
 * What storage already holds when a scenario starts. Only the states whose
 * past the repositories cannot write (when a Post was found, when a
 * Subscription ended); a scenario creates everything else through them.
 */
export type StoredState = {
    users?: User[]
    sources?: Source[]
    posts?: Post[]
    subscriptions?: Subscription[]
    userPosts?: UserPost[]
}

export type Scenario = {
    /** Storage that holds the given state. */
    open(state?: StoredState): Promise<Storage>
    /** An id no other scenario uses: every scenario shares one database. */
    id(name: string): string
    /** A Source address no other scenario uses. */
    link(name: string): string
}

const database = postgresTestDatabase()

/** Moves forward on every read, so two writes never share a time, as with `now()`. */
function movingClock(): () => Date {
    let last = 0
    return () => new Date((last = Math.max(last + 1, Date.now())))
}

async function openPostgres(state: StoredState = {}): Promise<Storage> {
    const { db, handle } = await database.connect()
    const { users, sources, posts, subscriptions, userPosts } = state
    if (users?.length)
        await db.insert(schema.users).values(
            users.map(({ id, email, createdAt }) => ({
                id,
                email,
                createdAt,
            })),
        )
    const storage: Storage = {
        sources: new PostgresSourceRepository(handle),
        posts: new PostgresPostRepository(handle),
        subscriptions: new PostgresSubscriptionRepository(handle),
        userPosts: new PostgresUserPostRepository(handle),
        users: new PostgresUserRepository(handle),
        notificationSettings: new PostgresNotificationSettingsRepository(
            handle,
        ),
        shortcuts: new PostgresShortcutSettingsRepository(handle),
        topics: new PostgresTopicRepository(handle),
        notifications: new PostgresNotificationRepository(handle),
        digests: new PostgresDigestRepository(handle),
        emailDeliveries: new PostgresEmailDeliveryRepository(handle),
        sourceHistories: new PostgresSourceHistoryRepository(handle),
        transaction: (work) => handle.transaction(work),
    }
    for (const source of sources ?? []) await storage.sources.save(source)
    if (posts?.length)
        await db.insert(schema.posts).values(
            posts.map((post) => ({
                id: post.id,
                rssLink: post.rssLink,
                title: post.title,
                link: post.link,
                pubDate: post.publishedAt ?? null,
                content: post.content,
                contentSnippet: post.contentSnippet,
                summary: post.summary,
                imageUrl: post.imageUrl ?? null,
                discoveredAt: post.discoveredAt ?? null,
            })),
        )
    if (subscriptions?.length)
        await db.insert(schema.subscriptions).values(
            subscriptions.map((row) => ({
                userId: row.userId,
                rssLink: row.rssLink,
                subscribedAt: row.subscribedAt,
                removedAt: row.removedAt ?? null,
                notify: row.notify,
                notifyEmail: row.notifyEmail,
            })),
        )
    if (userPosts?.length)
        await db.insert(schema.userPosts).values(
            userPosts.map((row) => ({
                userId: row.userId,
                postId: row.postId,
                rssLink: row.rssLink,
                readState: row.readState,
                favoriteAt: row.favoriteAt ?? null,
                laterAt: row.laterAt ?? null,
                playbackPosition: row.playback?.position ?? null,
                playbackDuration: row.playback?.duration ?? null,
                playbackUpdatedAt: row.playback?.updatedAt ?? null,
            })),
        )
    return storage
}

/**
 * Registers one scenario twice: on the in-memory adapter the other tests run
 * on, and on PostgreSQL (skipped without TEST_DATABASE_URL). So what the other
 * tests rely on is what production storage does.
 */
export function storageScenario(
    name: string,
    run: (scenario: Scenario) => Promise<void>,
) {
    const scenario = (open: Scenario["open"]): Scenario => {
        const unique = randomUUID()
        return {
            open,
            id: (name) => `${unique}-${name}`,
            link: (name) => `https://example.com/${unique}/${name}.xml`,
        }
    }
    test(`memory: ${name}`, () =>
        run(
            scenario(async (state) => memoryRepositories(state, movingClock())),
        ))
    test(`PostgreSQL: ${name}`, { skip: database.skip }, () =>
        run(scenario(openPostgres)),
    )
}

/** Before every scenario's own writes. */
export const PAST = new Date("2026-11-01T12:00:00.000Z")
export const hoursAfter = (time: Date, hours: number) =>
    new Date(time.getTime() + hours * 60 * 60 * 1000)

export const user = (id: string) =>
    new User({ id, email: `${id}@example.com`, createdAt: PAST })

export const source = (rssLink: string) =>
    new Source({ rssLink, title: "Source", lastFetchAt: PAST })

export const post = (id: string, rssLink: string, fields: Partial<Post> = {}) =>
    new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: "https://example.com/post",
        content: "content",
        contentSnippet: "snippet",
        summary: "summary",
        ...fields,
    })
