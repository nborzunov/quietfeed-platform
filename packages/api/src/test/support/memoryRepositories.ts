import { randomUUID } from "node:crypto"
import type { Transaction } from "../../application/transaction.js"
import type { Digest, DigestSummary } from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { ImageAsset } from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { Notification } from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type {
    SignInCode,
    SignInCodeRepository,
} from "../../domain/auth/signInCodeRepository.js"
import type {
    Session,
    SessionRepository,
} from "../../domain/auth/sessionRepository.js"
import { newestFirst, Post, postSummary } from "../../domain/posts/post.js"
import {
    decodeNullablePageCursor,
    decodePageCursor,
    encodePageCursor,
    type CursorPosition,
} from "../../infrastructure/db/pageCursor.js"
import {
    comparePostListEntries,
    comparePostListPositions,
    isInPostList,
    positionOf,
    type PostListEntry,
} from "../../domain/posts/postList.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SourceHistory } from "../../domain/sources/sourceHistory.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import {
    AlreadySubscribed,
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { followedWhenFound } from "../../domain/userPosts/postDistribution.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { MissingUser, type User } from "../../domain/users/user.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import { ShortcutSettings } from "../../domain/shortcuts/shortcutSettings.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import {
    TopicTree,
    type SubscriptionPlace,
    type TopicNode,
} from "../../domain/topics/topicTree.js"

type Seed = {
    sources?: Source[]
    posts?: Post[]
    subscriptions?: Subscription[]
    userPosts?: UserPost[]
    users?: User[]
    notificationSettings?: NotificationSettings[]
    notifications?: Notification[]
    digests?: Digest[]
    emailDeliveries?: EmailDelivery[]
    imageAssets?: ImageAsset[]
    topicTrees?: TopicTree[]
    sourceHistories?: SourceHistory[]
}

/** Newest time first, then the larger id: the order of Notifications and Digests. */
function compareNewest(left: CursorPosition, right: CursorPosition) {
    return (
        right.at.getTime() - left.at.getTime() ||
        (left.id < right.id ? 1 : left.id > right.id ? -1 : 0)
    )
}

/** Newest-first keyset page over an in-memory list. Throws InvalidPageCursor. */
function memoryPage<T>(
    rows: T[],
    position: (row: T) => CursorPosition,
    page: PageRequest,
): Page<T> {
    const after = page.cursor ? decodePageCursor(page.cursor) : undefined
    const rest = rows.filter(
        (row) => !after || compareNewest(position(row), after) > 0,
    )
    const items = rest.slice(0, page.limit)
    const last = items.at(-1)
    return {
        items,
        nextCursor:
            rest.length > page.limit && last
                ? encodePageCursor(position(last))
                : null,
    }
}

const userKey = (userId: string, id: string) => `${userId}\0${id}`

/**
 * Complete, stateful adapters; scenarios need not know which queries an
 * implementation uses. Transactions model sequential rollback, not Postgres
 * concurrency or isolation. `clock` is the store's own clock (PostgreSQL's
 * `now()`), used where a repository stamps time itself, such as claiming an
 * email delivery.
 */
export function memoryRepositories(
    seed: Seed = {},
    clock: () => Date = () => new Date(),
) {
    let sourceRows = new Map(
        (seed.sources ?? []).map((source) => [source.rssLink, source]),
    )
    let postRows = new Map((seed.posts ?? []).map((post) => [post.id, post]))
    let subscriptionRows = new Map(
        (seed.subscriptions ?? []).map((row) => [
            userKey(row.userId, row.rssLink),
            row,
        ]),
    )
    let userPostRows = new Map(
        (seed.userPosts ?? []).map((row) => [
            userKey(row.userId, row.postId),
            row,
        ]),
    )
    let userRows = new Map((seed.users ?? []).map((user) => [user.id, user]))
    let settingsRows = new Map(
        (seed.notificationSettings ?? []).map((row) => [row.userId, row]),
    )
    let notificationRows = new Map(
        (seed.notifications ?? []).map((row) => [row.id, row]),
    )
    let digestRows = new Map((seed.digests ?? []).map((row) => [row.id, row]))
    let deliveryRows = new Map(
        (seed.emailDeliveries ?? []).map((row) => [row.id, row]),
    )
    let imageRows = new Map(
        (seed.imageAssets ?? []).map((row) => [row.originUrl, row]),
    )
    /** Queued keys with the run that claimed them, if any. */
    let objectDeletions = new Map<string, string | undefined>()
    let historyRows = new Map(
        (seed.sourceHistories ?? []).map((row) => [row.rssLink, row]),
    )

    /*
     * PostgreSQL's foreign keys: a row whose user, Source or Post does not
     * exist is refused.
     */
    function requireUser(userId: string) {
        if (!userRows.has(userId)) throw new MissingUser(userId)
    }
    function requireSource(rssLink: string) {
        if (!sourceRows.has(rssLink))
            throw new Error(`No Source ${rssLink} is stored`)
    }
    function requirePost({
        postId,
        rssLink,
    }: {
        postId: string
        rssLink: string
    }) {
        if (postRows.get(postId)?.rssLink !== rssLink)
            throw new Error(`No Post ${postId} of ${rssLink} is stored`)
    }
    function requireNotificationTarget({ target }: Notification) {
        if (target.type === "new_post") requirePost(target)
        else if (target.type === "new_posts_burst")
            requireSource(target.rssLink)
        else requireDigest(target.digestId)
    }
    function requireDigest(id: string) {
        if (!digestRows.has(id)) throw new Error(`No Digest ${id} is stored`)
    }
    function requireDeliveryTarget({ target }: EmailDelivery) {
        if (target.kind === "digest") requireDigest(target.digestId)
        else if (!notificationRows.has(target.notificationId))
            throw new Error(
                `No Notification ${target.notificationId} is stored`,
            )
    }
    // A seed holds only states PostgreSQL could.
    for (const row of [
        ...(seed.subscriptions ?? []),
        ...(seed.userPosts ?? []),
        ...(seed.notificationSettings ?? []),
        ...(seed.notifications ?? []),
        ...(seed.digests ?? []),
        ...(seed.emailDeliveries ?? []),
        ...(seed.topicTrees ?? []),
    ])
        requireUser(row.userId)
    for (const row of [
        ...(seed.posts ?? []),
        ...(seed.subscriptions ?? []),
        ...(seed.sourceHistories ?? []),
    ])
        requireSource(row.rssLink)
    seed.userPosts?.forEach(requirePost)
    seed.digests?.forEach((digest) => digest.posts.forEach(requirePost))
    seed.notifications?.forEach(requireNotificationTarget)
    seed.emailDeliveries?.forEach(requireDeliveryTarget)

    const sources: SourceRepository = {
        async listForCrawl() {
            const activeLinks = new Set(
                [...subscriptionRows.values()]
                    .filter((subscription) => !subscription.removedAt)
                    .map((subscription) => subscription.rssLink),
            )
            return [...sourceRows.values()].map((source) => ({
                source,
                hasActiveSubscribers: activeLinks.has(source.rssLink),
            }))
        },
        // Sequential in memory: nothing interleaves with a subscribe.
        async lockForSubscribe(rssLink) {
            return sourceRows.get(rssLink) ?? null
        },
        async list() {
            return [...sourceRows.values()]
        },
        async listByLinks(links) {
            return [...sourceRows.values()].filter((row) =>
                links.includes(row.rssLink),
            )
        },
        async findByLink(link) {
            return sourceRows.get(link) ?? null
        },
        async save(source) {
            sourceRows.set(source.rssLink, source)
        },
    }
    /** The Mark all as read batch of each UserPost it made read (by user key). */
    let readBatches = new Map<string, string>()
    /** The user's state for a Post in their feed: stored, or the default. */
    function stateOf(userId: string, post: Post): UserPost | null {
        const stored = userPostRows.get(userKey(userId, post.id))
        if (stored) return stored
        const subscription = subscriptionRows.get(userKey(userId, post.rssLink))
        return followedWhenFound(subscription, post)
            ? UserPost.byDefault({
                  userId,
                  postId: post.id,
                  rssLink: post.rssLink,
              })
            : null
    }
    /** Stores a state only when it differs from the default, or Undo still needs it. */
    function storeState(userPost: UserPost) {
        const key = userKey(userPost.userId, userPost.postId)
        if (userPost.isDefault && !readBatches.has(key))
            userPostRows.delete(key)
        else userPostRows.set(key, userPost)
    }
    /** Every Post in a user's feed with what list rules read. */
    function listedPosts(userId: string) {
        return [...postRows.values()].flatMap((post) => {
            const userPost = stateOf(userId, post)
            if (!userPost) return []
            const source = sourceRows.get(post.rssLink) ?? null
            const subscription = subscriptionRows.get(
                userKey(userId, post.rssLink),
            )
            const subscribed =
                subscription !== undefined && !subscription.removedAt
            const entry: PostListEntry = {
                id: post.id,
                rssLink: post.rssLink,
                title: post.title,
                ...(source?.kind ? { kind: source.kind } : {}),
                ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
                ...(post.discoveredAt
                    ? { discoveredAt: post.discoveredAt }
                    : {}),
                read: userPost.readState === "read",
                ...(userPost.favoriteAt
                    ? { favoriteAt: userPost.favoriteAt }
                    : {}),
                ...(userPost.laterAt ? { laterAt: userPost.laterAt } : {}),
                subscribed,
            }
            return [
                {
                    entry,
                    listed: {
                        userPost,
                        post: postSummary(post),
                        source,
                        subscribed,
                    },
                },
            ]
        })
    }
    const posts: PostRepository = {
        async storedIds(rssLink, ids) {
            return new Set(
                ids.filter((id) => postRows.get(id)?.rssLink === rssLink),
            )
        },
        async publicationsByLinks(links) {
            const eligible = new Set(links)
            const byLink = new Map<string, { count: number; latestAt?: Date }>()
            for (const row of newestFirst([...postRows.values()])) {
                if (!eligible.has(row.rssLink)) continue
                const stats = byLink.get(row.rssLink)
                if (stats) stats.count++
                else
                    byLink.set(row.rssLink, {
                        count: 1,
                        ...(row.publishedAt
                            ? { latestAt: row.publishedAt }
                            : {}),
                    })
            }
            return byLink
        },
        async listByLink(link) {
            return newestFirst(
                [...postRows.values()].filter((row) => row.rssLink === link),
            )
        },
        async listByIds(ids) {
            return [...postRows.values()].filter((row) => ids.includes(row.id))
        },
        async listAfter(afterId, limit) {
            return [...postRows.values()]
                .filter((row) => afterId === undefined || row.id > afterId)
                .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
                .slice(0, limit)
        },
        async listDiscoveredWhileSubscribed(userId, period) {
            const within = (at: Date, start: Date, end?: Date) =>
                at.getTime() >= start.getTime() &&
                (!end || at.getTime() < end.getTime())
            return [...postRows.values()]
                .filter((post) => {
                    const at = post.discoveredAt
                    const subscription = subscriptionRows.get(
                        userKey(userId, post.rssLink),
                    )
                    return (
                        at !== undefined &&
                        subscription !== undefined &&
                        within(at, period.start, period.end) &&
                        within(
                            at,
                            subscription.subscribedAt,
                            subscription.removedAt,
                        )
                    )
                })
                .sort(
                    (left, right) =>
                        right.discoveredAt!.getTime() -
                            left.discoveredAt!.getTime() ||
                        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
                )
                .map(({ id, rssLink, title }) => ({ id, rssLink, title }))
        },
        async olderImagePosts(link, { afterId, limit }) {
            return [...postRows.values()]
                .filter(
                    (post) =>
                        post.rssLink === link &&
                        !post.discoveredAt &&
                        post.imageUrl &&
                        (afterId === undefined || post.id > afterId),
                )
                .sort((left, right) => (left.id < right.id ? -1 : 1))
                .slice(0, limit)
                .map((post) => ({
                    id: post.id,
                    imageUrl: post.imageUrl!,
                    link: post.link,
                    content: post.content,
                }))
        },
        async addOlder(input) {
            const stored: Post[] = []
            for (const post of input) requireSource(post.rssLink)
            for (const post of input) {
                if (postRows.has(post.id)) continue
                postRows.set(
                    post.id,
                    new Post({ ...post, discoveredAt: undefined }),
                )
                stored.push(post)
            }
            return stored
        },
        async saveAll(input) {
            const stored: Post[] = []
            // An id listed twice is one Post: the last one given.
            const byId = new Map(input.map((post) => [post.id, post]))
            for (const post of byId.values()) requireSource(post.rssLink)
            const foundAt = clock()
            for (const post of byId.values()) {
                const existing = postRows.get(post.id)
                if (existing && existing.rssLink !== post.rssLink) continue
                postRows.set(
                    post.id,
                    new Post({
                        ...post,
                        imageUrl: post.imageUrl ?? existing?.imageUrl,
                        // The store's clock, whatever the given Post says.
                        discoveredAt: existing
                            ? existing.discoveredAt
                            : foundAt,
                    }),
                )
                if (!existing) stored.push(post)
            }
            return stored
        },
    }
    const subscriptions: SubscriptionRepository = {
        async listByUser(userId) {
            return [...subscriptionRows.values()].filter(
                (row) => row.userId === userId && !row.removedAt,
            )
        },
        async listByUserWithSources(userId) {
            return (await subscriptions.listByUser(userId)).map(
                (subscription) => ({
                    subscription,
                    source: sourceRows.get(subscription.rssLink) ?? null,
                }),
            )
        },
        async listActiveLinks(userIds) {
            const links = new Map<string, Set<string>>()
            for (const {
                userId,
                rssLink,
                removedAt,
            } of subscriptionRows.values())
                if (!removedAt && userIds.includes(userId))
                    links.set(
                        userId,
                        (links.get(userId) ?? new Set()).add(rssLink),
                    )
            return links
        },
        async listByLink(link) {
            return [...subscriptionRows.values()].filter(
                (row) => row.rssLink === link && !row.removedAt,
            )
        },
        async subscribedBefore(link) {
            return [...subscriptionRows.values()].some(
                (row) => row.rssLink === link,
            )
        },
        async listNotifyByLink(link) {
            return [...subscriptionRows.values()].filter(
                (row) => row.rssLink === link && row.notify && !row.removedAt,
            )
        },
        async find(userId, link) {
            const row = subscriptionRows.get(userKey(userId, link))
            return row?.removedAt ? null : (row ?? null)
        },
        async create(subscription) {
            const { userId, rssLink, subscribedAt } = subscription
            requireUser(userId)
            requireSource(rssLink)
            const key = userKey(userId, rssLink)
            const existing = subscriptionRows.get(key)
            if (existing && !existing.removedAt) throw new AlreadySubscribed()
            // Notify starts off; resubscribing keeps the saved choice.
            subscriptionRows.set(
                key,
                new Subscription({
                    userId,
                    rssLink,
                    subscribedAt,
                    notify: existing?.notify,
                    notifyEmail: existing?.notifyEmail,
                }),
            )
        },
        async saveNotify(userId, link, preference) {
            const key = userKey(userId, link)
            const existing = subscriptionRows.get(key)
            if (!existing || existing.removedAt) throw new NotSubscribed()
            const saved = new Subscription({
                ...existing,
                notify: preference.notify ?? existing.notify,
                notifyEmail: preference.email ?? existing.notifyEmail,
            })
            subscriptionRows.set(key, saved)
            return saved
        },
        async disableSourceEmail(userId, rssLink) {
            const key = userKey(userId, rssLink)
            const subscription = subscriptionRows.get(key)
            if (subscription?.notifyEmail)
                subscriptionRows.set(
                    key,
                    new Subscription({ ...subscription, notifyEmail: false }),
                )
        },
        async countNotify(userId) {
            return [...subscriptionRows.values()].filter(
                (row) => row.userId === userId && row.notify && !row.removedAt,
            ).length
        },
        async disableAllNotify(userId) {
            let active = 0
            for (const [key, row] of subscriptionRows) {
                if (row.userId !== userId || !row.notify) continue
                if (!row.removedAt) active++
                subscriptionRows.set(
                    key,
                    new Subscription({ ...row, notify: false }),
                )
            }
            return active
        },
        async delete(userId, link) {
            const key = userKey(userId, link)
            const subscription = subscriptionRows.get(key)
            if (!subscription || subscription.removedAt)
                throw new NotSubscribed()
            const ended = subscription.remove(clock())
            subscriptionRows.set(key, ended)
            return ended
        },
    }
    const userPosts: UserPostRepository = {
        async unreadByUsersForSource(userIds, rssLink) {
            const counts = new Map<string, { total: number; source: number }>()
            const users = new Set(userIds)
            for (const row of userPostRows.values()) {
                if (row.readState !== "unread" || !users.has(row.userId))
                    continue
                const count = counts.get(row.userId) ?? { total: 0, source: 0 }
                if (row.rssLink === rssLink) count.source++
                const subscription = subscriptionRows.get(
                    userKey(row.userId, row.rssLink),
                )
                if (subscription && !subscription.removedAt) count.total++
                counts.set(row.userId, count)
            }
            return counts
        },
        async listPage(list, page) {
            const after = page.cursor
                ? decodeNullablePageCursor(page.cursor)
                : undefined
            const rows = listedPosts(list.userId)
                .filter(({ entry }) => isInPostList(list, entry))
                .sort((left, right) =>
                    comparePostListEntries(list.order)(left.entry, right.entry),
                )
                .filter(
                    ({ entry }) =>
                        !after ||
                        comparePostListPositions(
                            list.order,
                            positionOf(list.order, entry),
                            after,
                        ) > 0,
                )
            const items = rows.slice(0, page.limit)
            const last = items.at(-1)?.entry
            const endCursor = last
                ? encodePageCursor(positionOf(list.order, last))
                : (page.cursor ?? null)
            return {
                items: items.map(({ listed }) => listed),
                nextCursor: rows.length > page.limit ? endCursor : null,
                endCursor,
            }
        },
        async countList(list) {
            return listedPosts(list.userId).filter(({ entry }) =>
                isInPostList(list, entry),
            ).length
        },
        async findWithPost(userId, postId) {
            const post = postRows.get(postId)
            const userPost = post && stateOf(userId, post)
            if (!userPost || !post) return null
            const subscription = subscriptionRows.get(
                userKey(userId, post.rssLink),
            )
            return {
                userPost,
                post,
                source: sourceRows.get(post.rssLink) ?? null,
                subscribed:
                    subscription !== undefined && !subscription.removedAt,
            }
        },
        async markAllRead(marking, batchId) {
            const changed: UserPost[] = []
            for (const { entry, listed } of listedPosts(marking.list.userId)) {
                if (!marking.covers(entry)) continue
                const read = new UserPost({
                    ...listed.userPost,
                    readState: "read",
                })
                const key = userKey(read.userId, read.postId)
                userPostRows.set(key, read)
                readBatches.set(key, batchId)
                changed.push(read)
            }
            // Only the latest marking that changed something can be undone.
            if (changed.length > 0)
                for (const [key, batch] of readBatches) {
                    const row = userPostRows.get(key)
                    if (
                        batch === batchId ||
                        row?.userId !== marking.list.userId
                    )
                        continue
                    readBatches.delete(key)
                    storeState(row)
                }
            return changed
        },
        async markUnread(userId, batchId) {
            const changed: UserPost[] = []
            for (const [key, batch] of readBatches) {
                const row = userPostRows.get(key)
                if (batch !== batchId || row?.userId !== userId) continue
                readBatches.delete(key)
                if (row.readState !== "read") continue
                const unread = new UserPost({ ...row, readState: "unread" })
                userPostRows.set(key, unread)
                changed.push(unread)
            }
            return changed
        },
        async setRead(userId, postId, read) {
            const post = postRows.get(postId)
            const row = post && stateOf(userId, post)
            if (!row) return null
            readBatches.delete(userKey(userId, postId))
            const next = new UserPost({
                ...row,
                readState: read ? "read" : "unread",
            })
            storeState(next)
            return next
        },
        async savePlayback(userId, postId, record) {
            const post = postRows.get(postId)
            const row = post && stateOf(userId, post)
            if (!row) return null
            const next = record(row)
            if (next.readState !== row.readState)
                readBatches.delete(userKey(userId, postId))
            storeState(next)
            return next
        },
        async currentTime() {
            return clock()
        },
        async find(userId, id) {
            const post = postRows.get(id)
            return post ? stateOf(userId, post) : null
        },
        async listByPostIds(userId, ids) {
            return ids.flatMap((id) => {
                const row = userPostRows.get(userKey(userId, id))
                return row ? [row] : []
            })
        },
        async listByUserAndLink(userId, link) {
            return [...userPostRows.values()].filter(
                (row) => row.userId === userId && row.rssLink === link,
            )
        },
        async countUnreadByLinks(userId, links) {
            const result = new Map<string, number>()
            for (const row of userPostRows.values()) {
                if (
                    row.userId === userId &&
                    row.readState === "unread" &&
                    links.includes(row.rssLink)
                ) {
                    result.set(row.rssLink, (result.get(row.rssLink) ?? 0) + 1)
                }
            }
            return result
        },
        async countUnreadTotal(userId) {
            let total = 0
            for (const row of userPostRows.values()) {
                const subscription = subscriptionRows.get(
                    userKey(userId, row.rssLink),
                )
                if (
                    row.userId === userId &&
                    row.readState === "unread" &&
                    subscription &&
                    !subscription.removedAt
                )
                    total++
            }
            return total
        },
        async addMissing(input) {
            // A state listed twice is one row: the last one given.
            const missing = [
                ...new Map(
                    input.map((row) => [userKey(row.userId, row.postId), row]),
                ),
            ].filter(([key]) => !userPostRows.has(key))
            for (const [, row] of missing) {
                requireUser(row.userId)
                requirePost(row)
            }
            return missing.map(([key, row]) => {
                // Only the read state: new Posts are in no collection.
                const { userId, postId, rssLink, readState } = row
                const added = new UserPost({
                    userId,
                    postId,
                    rssLink,
                    readState,
                })
                userPostRows.set(key, added)
                return added
            })
        },
        async toggle(userId, postId, field, at) {
            const post = postRows.get(postId)
            const existing = post && stateOf(userId, post)
            if (!existing) return null
            if (field === "read") readBatches.delete(userKey(userId, postId))
            const updated =
                field === "read"
                    ? existing.toggleRead()
                    : existing.toggleCollection(field, at)
            storeState(updated)
            return updated
        },
    }
    const users: UserRepository = {
        async findById(id) {
            return userRows.get(id) ?? null
        },
        async findByEmail(email) {
            return (
                [...userRows.values()].find((user) => user.email === email) ??
                null
            )
        },
        async save(user) {
            if (userRows.has(user.id) || (await users.findByEmail(user.email)))
                throw new Error(`User ${user.id} is already stored`)
            userRows.set(user.id, user)
        },
    }
    let shortcutRows = new Map<string, ShortcutSettings>()
    const shortcuts: ShortcutSettingsRepository = {
        async find(userId) {
            if (!userRows.has(userId)) return null
            return shortcutRows.get(userId) ?? ShortcutSettings.defaults(userId)
        },
        async save(settings) {
            if (!userRows.has(settings.userId)) return false
            shortcutRows.set(settings.userId, settings)
            return true
        },
    }
    let topicRows = new Map<string, readonly TopicNode[]>(
        (seed.topicTrees ?? []).map((tree) => [tree.userId, tree.topics]),
    )
    let placeRows = new Map<string, Omit<SubscriptionPlace, "rssLink">>(
        (seed.topicTrees ?? []).flatMap((tree) =>
            tree.subscriptions.map(
                ({ rssLink, ...place }) =>
                    [userKey(tree.userId, rssLink), place] as const,
            ),
        ),
    )
    const topics: TopicRepository = {
        async load(userId) {
            const active = [...subscriptionRows.values()].filter(
                (row) => row.userId === userId && !row.removedAt,
            )
            return new TopicTree({
                userId,
                topics: topicRows.get(userId) ?? [],
                subscriptions: active.map((row, index) => ({
                    rssLink: row.rssLink,
                    // Never placed: after the placed ones, in subscription order.
                    ...(placeRows.get(userKey(userId, row.rssLink)) ?? {
                        topicId: null,
                        position: 1_000_000 + index,
                    }),
                })),
            })
        },
        async save(previous, next) {
            const deleted = new Set(
                previous.deletedIn(next).map((topic) => topic.id),
            )
            for (const [key, place] of placeRows)
                if (place.topicId && deleted.has(place.topicId))
                    placeRows.set(key, { ...place, topicId: null })
            for (const { rssLink, ...place } of next.subscriptions)
                placeRows.set(userKey(next.userId, rssLink), place)
            topicRows.set(next.userId, next.topics)
        },
    }
    const notificationSettings: NotificationSettingsRepository = {
        async find(userId) {
            if (!userRows.has(userId)) return null
            return (
                settingsRows.get(userId) ??
                NotificationSettings.defaults(userId)
            )
        },
        async listByUserIds(userIds) {
            return [...new Set(userIds)].flatMap((userId) =>
                userRows.has(userId)
                    ? [
                          settingsRows.get(userId) ??
                              NotificationSettings.defaults(userId),
                      ]
                    : [],
            )
        },
        async patch(userId, patch) {
            const current = await notificationSettings.find(userId)
            if (!current) return null
            const next = new NotificationSettings({
                userId,
                timezone:
                    patch.timezone === undefined
                        ? current.timezone
                        : patch.timezone,
                emailEnabled: patch.emailEnabled ?? current.emailEnabled,
                digest: current.digest.with(patch.digest ?? {}),
            })
            settingsRows.set(userId, next)
            return next
        },
        async save(settings) {
            if (userRows.has(settings.userId))
                settingsRows.set(settings.userId, settings)
        },
        async listDigestCandidates() {
            return [...settingsRows.values()]
                .filter((settings) => settings.digest.enabled)
                .map((settings) => ({
                    settings,
                    latestPeriodEnd:
                        newestDigests(settings.userId)[0]?.periodEnd ?? null,
                }))
        },
    }
    const newestNotifications = (userId: string) =>
        [...notificationRows.values()]
            .filter((row) => row.userId === userId)
            .sort((left, right) =>
                compareNewest(
                    { at: left.createdAt, id: left.id },
                    { at: right.createdAt, id: right.id },
                ),
            )
    const notifications: NotificationRepository = {
        async create(notification) {
            const existing = [...notificationRows.values()].find(
                (row) =>
                    row.userId === notification.userId &&
                    row.dedupeKey === notification.dedupeKey,
            )
            if (existing) return { notification: existing, created: false }
            requireUser(notification.userId)
            requireNotificationTarget(notification)
            notificationRows.set(notification.id, notification)
            return { notification, created: true }
        },
        async createMany(input) {
            const records = []
            for (const notification of input)
                records.push(await notifications.create(notification))
            return records
        },
        async findById(userId, id) {
            const row = notificationRows.get(id)
            return row?.userId === userId ? row : null
        },
        async listByUser(userId, page) {
            return memoryPage(
                newestNotifications(userId),
                (row) => ({ at: row.createdAt, id: row.id }),
                page,
            )
        },
        async countUnread(userId) {
            return newestNotifications(userId).filter((row) => !row.read).length
        },
        async countUnreadByUsers(userIds) {
            const counts = new Map<string, number>()
            const users = new Set(userIds)
            for (const row of notificationRows.values())
                if (!row.read && users.has(row.userId))
                    counts.set(row.userId, (counts.get(row.userId) ?? 0) + 1)
            return counts
        },
        async markRead(userId, id, at) {
            const row = notificationRows.get(id)
            if (row?.userId !== userId) return null
            const read = row.markRead(at)
            notificationRows.set(id, read)
            return { notification: read, changed: !row.read }
        },
        async markPostRead(userId, postId, at) {
            const row = newestNotifications(userId).find(
                (row) => !row.read && row.isReadByOpeningPost(postId),
            )
            if (!row) return 0
            notificationRows.set(row.id, row.markRead(at))
            return 1
        },
        async markAllRead(userId, at) {
            let changed = 0
            for (const row of newestNotifications(userId)) {
                if (row.read) continue
                notificationRows.set(row.id, row.markRead(at))
                changed++
            }
            return changed
        },
    }
    const summary = (digest: Digest): DigestSummary => ({
        id: digest.id,
        userId: digest.userId,
        frequency: digest.frequency,
        periodStart: digest.periodStart,
        periodEnd: digest.periodEnd,
        createdAt: digest.createdAt,
        postCount: digest.postCount,
    })
    const newestDigests = (userId: string) =>
        [...digestRows.values()]
            .filter((row) => row.userId === userId)
            .sort(
                (left, right) =>
                    right.periodStart.getTime() - left.periodStart.getTime(),
            )
    const digests: DigestRepository = {
        async create(digest) {
            const duplicate = [...digestRows.values()].some(
                (row) =>
                    row.userId === digest.userId &&
                    row.periodStart.getTime() === digest.periodStart.getTime(),
            )
            if (duplicate) return false
            requireUser(digest.userId)
            digest.posts.forEach(requirePost)
            digestRows.set(digest.id, digest)
            return true
        },
        async findById(userId, id) {
            const row = digestRows.get(id)
            return row?.userId === userId ? row : null
        },
        async readContent(userId, id) {
            const digest = await digests.findById(userId, id)
            if (!digest) return null
            return {
                digest: summary(digest),
                entries: digest.posts.flatMap(({ postId, rssLink }) => {
                    const post = postRows.get(postId)
                    return post
                        ? [
                              {
                                  rssLink,
                                  post,
                                  source: sourceRows.get(rssLink) ?? null,
                                  state:
                                      userPostRows.get(
                                          userKey(userId, postId),
                                      ) ?? null,
                              },
                          ]
                        : []
                }),
            }
        },
        async listPreviews(userId, ids) {
            return ids.flatMap((id) => {
                const digest = digestRows.get(id)
                if (digest?.userId !== userId) return []
                const { frequency, periodStart, periodEnd } = digest
                return [{ id, frequency, periodStart, periodEnd }]
            })
        },
        async findLatest(userId) {
            const latest = newestDigests(userId)[0]
            return latest ? summary(latest) : null
        },
        async listByUser(userId, page) {
            return memoryPage(
                newestDigests(userId).map(summary),
                (row) => ({ at: row.periodStart, id: row.id }),
                page,
            )
        },
    }
    const sameTarget = (left: EmailDelivery, right: EmailDelivery) =>
        JSON.stringify(left.target) === JSON.stringify(right.target)
    const emailDeliveries: EmailDeliveryRepository = {
        async enqueueMany(input) {
            const deliveries = []
            for (const delivery of input) {
                const record = await emailDeliveries.enqueue(delivery)
                if (!record.created)
                    throw new Error(
                        "A new Notification already has an Email delivery",
                    )
                deliveries.push(record.delivery)
            }
            return deliveries
        },
        async listByNotificationIds(notificationIds) {
            const ids = new Set(notificationIds)
            return [...deliveryRows.values()].filter(
                ({ target }) =>
                    target.kind === "notification" &&
                    ids.has(target.notificationId),
            )
        },
        async enqueue(delivery) {
            const existing = [...deliveryRows.values()].find((row) =>
                sameTarget(row, delivery),
            )
            if (existing) return { delivery: existing, created: false }
            requireUser(delivery.userId)
            requireDeliveryTarget(delivery)
            deliveryRows.set(delivery.id, delivery)
            return { delivery, created: true }
        },
        async findById(id) {
            return deliveryRows.get(id) ?? null
        },
        async findByTarget(target) {
            return (
                [...deliveryRows.values()].find(
                    (row) =>
                        JSON.stringify(row.target) === JSON.stringify(target),
                ) ?? null
            )
        },
        async transition(from, to) {
            const stored = deliveryRows.get(from.id)
            if (
                stored?.status !== from.status ||
                stored.attempts !== from.attempts ||
                stored.updatedAt.getTime() !== from.updatedAt.getTime()
            )
                return false
            deliveryRows.set(to.id, to)
            return true
        },
        async claim(from, leaseMs) {
            const stored = deliveryRows.get(from.id)
            const now = clock()
            if (
                !stored ||
                stored.done ||
                stored.status !== from.status ||
                stored.attempts !== from.attempts ||
                stored.updatedAt.getTime() !== from.updatedAt.getTime() ||
                (stored.status === "sending" &&
                    now.getTime() - stored.updatedAt.getTime() < leaseMs)
            )
                return null
            const claimed = stored.markSending(now)
            deliveryRows.set(claimed.id, claimed)
            return claimed
        },
        async listStuck({ olderThan, limit }) {
            return [...deliveryRows.values()]
                .filter(
                    (row) =>
                        (row.status === "pending" ||
                            row.status === "sending") &&
                        row.updatedAt.getTime() < olderThan.getTime(),
                )
                .sort(
                    (left, right) =>
                        left.updatedAt.getTime() - right.updatedAt.getTime(),
                )
                .slice(0, limit)
        },
    }
    const imageAssets: ImageAssetRepository = {
        async registerMany(input) {
            const result = new Map<string, ImageAsset>()
            for (const asset of input)
                result.set(
                    asset.originUrl,
                    (await imageAssets.register(asset)).asset,
                )
            return result
        },
        async findByOriginUrl(url) {
            return imageRows.get(url.trim()) ?? null
        },
        async findByOriginUrls(urls) {
            const result = new Map<string, ImageAsset>()
            for (const url of urls) {
                const row = imageRows.get(url.trim())
                if (row) result.set(row.originUrl, row)
            }
            return result
        },
        async register(asset) {
            const existing = imageRows.get(asset.originUrl)
            if (existing) return { asset: existing, created: false }
            imageRows.set(asset.originUrl, asset)
            return { asset, created: true }
        },
        async save(asset) {
            imageRows.set(asset.originUrl, asset)
            for (const key of Object.values(asset.variants))
                if (key) objectDeletions.delete(key)
        },
        async listByStatus(status, { updatedBefore, limit }) {
            return [...imageRows.values()]
                .filter(
                    (row) =>
                        row.status === status &&
                        row.updatedAt.getTime() < updatedBefore.getTime(),
                )
                .sort(
                    (left, right) =>
                        left.updatedAt.getTime() - right.updatedAt.getTime(),
                )
                .slice(0, limit)
        },
        async listReady({ after, limit }) {
            const ready = [...imageRows.values()]
                .filter(
                    (row) =>
                        row.status === "ready" &&
                        (after === undefined || row.originUrl > after),
                )
                .sort((left, right) =>
                    left.originUrl < right.originUrl ? -1 : 1,
                )
            const assets = ready.slice(0, limit)
            return ready.length > limit
                ? { assets, next: assets.at(-1)!.originUrl }
                : { assets }
        },
        async queueObjectDeletions(keys) {
            for (const key of keys)
                if (!objectDeletions.has(key))
                    objectDeletions.set(key, undefined)
        },
        async claimObjectDeletions(limit, run = randomUUID()) {
            const listed = new Set(
                [...imageRows.values()].flatMap((row) =>
                    Object.values(row.variants),
                ),
            )
            const claimed = [...objectDeletions]
                .filter(([, claimedBy]) => claimedBy !== run)
                .map(([key]) => key)
                .sort()
                .slice(0, limit)
            for (const key of claimed)
                if (listed.has(key)) objectDeletions.delete(key)
                else objectDeletions.set(key, run)
            return claimed.map((key) => ({ key, inUse: listed.has(key) }))
        },
        async finishObjectDeletions(keys) {
            for (const key of keys) objectDeletions.delete(key)
        },
    }
    const sourceHistories: SourceHistoryRepository = {
        async start(history) {
            if (!sourceRows.has(history.rssLink))
                throw new Error(`No Source ${history.rssLink}`)
            if (historyRows.has(history.rssLink)) return false
            historyRows.set(history.rssLink, history)
            return true
        },
        async find(link) {
            return historyRows.get(link) ?? null
        },
        // Sequential in memory: nothing interleaves with a page.
        async lockForPage(link) {
            return historyRows.get(link) ?? null
        },
        async save(history) {
            if (historyRows.has(history.rssLink))
                historyRows.set(history.rssLink, history)
        },
        async listLoading(limit) {
            return [...historyRows.values()]
                .filter((row) => row.isLoading)
                .sort(
                    (left, right) =>
                        left.updatedAt.getTime() - right.updatedAt.getTime(),
                )
                .slice(0, limit)
        },
        async listFailedBefore(failedBefore, limit) {
            return [...historyRows.values()]
                .filter(
                    (row) =>
                        row.state === "failed" &&
                        row.updatedAt.getTime() <= failedBefore.getTime(),
                )
                .sort(
                    (left, right) =>
                        left.updatedAt.getTime() - right.updatedAt.getTime(),
                )
                .slice(0, limit)
        },
        async listLoadingOf(links) {
            return links.flatMap((link) => {
                const row = historyRows.get(link)
                return row?.isLoading ? [row] : []
            })
        },
        async statesByLinks(links) {
            return new Map(
                links.flatMap((link) => {
                    const row = historyRows.get(link)
                    return row ? [[link, row.state] as const] : []
                }),
            )
        },
    }
    const transaction: Transaction = async (work) => {
        const snapshot = [
            new Map(sourceRows),
            new Map(postRows),
            new Map(subscriptionRows),
            new Map(userPostRows),
            new Map(userRows),
            new Map(settingsRows),
            new Map(notificationRows),
            new Map(digestRows),
            new Map(deliveryRows),
            new Map(imageRows),
            new Map(historyRows),
            new Map(readBatches),
            new Map(shortcutRows),
            new Map(topicRows),
            new Map(placeRows),
            new Map(objectDeletions),
        ] as const
        try {
            return await work()
        } catch (error) {
            ;[
                sourceRows,
                postRows,
                subscriptionRows,
                userPostRows,
                userRows,
                settingsRows,
                notificationRows,
                digestRows,
                deliveryRows,
                imageRows,
                historyRows,
                readBatches,
                shortcutRows,
                topicRows,
                placeRows,
                objectDeletions,
            ] = snapshot
            throw error
        }
    }
    return {
        sources,
        posts,
        subscriptions,
        userPosts,
        users,
        notificationSettings,
        shortcuts,
        topics,
        notifications,
        digests,
        emailDeliveries,
        imageAssets,
        sourceHistories,
        transaction,
    }
}

export function memoryAuthRepositories() {
    const { users, transaction: userTransaction } = memoryRepositories()
    let codes: SignInCode[] = []
    let sessions: Session[] = []
    const signInCodes: SignInCodeRepository = {
        async latest(email) {
            return (
                codes
                    .filter((code) => code.email === email)
                    .sort(
                        (left, right) =>
                            right.createdAt.getTime() -
                            left.createdAt.getTime(),
                    )[0] ?? null
            )
        },
        async invalidateUnused(email, usedAt) {
            codes = codes.map((code) =>
                code.email === email && !code.usedAt
                    ? { ...code, usedAt }
                    : code,
            )
        },
        async insert(code) {
            codes.push({ ...code })
        },
        async incrementAttempts(id) {
            codes = codes.map((code) =>
                code.id === id
                    ? { ...code, attempts: code.attempts + 1 }
                    : code,
            )
        },
        async markUsed(id, usedAt) {
            const code = codes.find((code) => code.id === id)
            if (!code || code.usedAt) return false
            codes = codes.map((code) =>
                code.id === id ? { ...code, usedAt } : code,
            )
            return true
        },
        async delete(id) {
            codes = codes.filter((code) => code.id !== id)
        },
    }
    const sessionRepository: SessionRepository = {
        async insert(session) {
            sessions.push({ ...session })
        },
        async findActiveUserId(tokenHash, now) {
            return (
                sessions.find(
                    (session) =>
                        session.tokenHash === tokenHash &&
                        session.expiresAt.getTime() > now.getTime(),
                )?.userId ?? null
            )
        },
        async findActiveUser(tokenHash, now) {
            const userId = await sessionRepository.findActiveUserId(
                tokenHash,
                now,
            )
            return userId ? users.findById(userId) : null
        },
        async delete(tokenHash) {
            sessions = sessions.filter(
                (session) => session.tokenHash !== tokenHash,
            )
        },
    }
    const transaction: Transaction = (work) =>
        userTransaction(async () => {
            const snapshot = {
                codes: codes.map((code) => ({ ...code })),
                sessions: sessions.map((session) => ({ ...session })),
            }
            try {
                return await work()
            } catch (error) {
                codes = snapshot.codes
                sessions = snapshot.sessions
                throw error
            }
        })
    return { users, signInCodes, sessions: sessionRepository, transaction }
}
