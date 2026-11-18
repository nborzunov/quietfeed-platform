import type { Transaction } from "../../application/transaction.js"
import type { SignInCode, SignInCodeRepository } from "../../domain/auth/signInCodeRepository.js"
import type { Session, SessionRepository } from "../../domain/auth/sessionRepository.js"
import { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { AlreadySubscribed, NotSubscribed, type Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { User } from "../../domain/users/user.js"
import type { UserRepository } from "../../domain/users/userRepository.js"

type Seed = {
    sources?: Source[]
    posts?: Post[]
    subscriptions?: Subscription[]
    userPosts?: UserPost[]
    users?: User[]
}

const userKey = (userId: string, id: string) => `${userId}\0${id}`

/** Complete, stateful adapters; scenarios need not know which queries an implementation uses.
 * Transactions model sequential rollback, not Postgres concurrency or isolation.
 */
export function memoryRepositories(seed: Seed = {}) {
    let sourceRows = new Map((seed.sources ?? []).map(source => [source.rssLink, source]))
    let postRows = new Map((seed.posts ?? []).map(post => [post.id, post]))
    let subscriptionRows = new Map((seed.subscriptions ?? []).map(row => [userKey(row.userId, row.rssLink), row]))
    let userPostRows = new Map((seed.userPosts ?? []).map(row => [userKey(row.userId, row.postId), row]))
    let userRows = new Map((seed.users ?? []).map(user => [user.id, user]))

    const sources: SourceRepository = {
        async list() { return [...sourceRows.values()] },
        async listByLinks(links) { return [...sourceRows.values()].filter(row => links.includes(row.rssLink)) },
        async findByLink(link) { return sourceRows.get(link) ?? null },
        async save(source) { sourceRows.set(source.rssLink, source) },
    }
    const posts: PostRepository = {
        async countByLinks(links) {
            const result = new Map<string, number>()
            for (const post of postRows.values()) {
                if (links.includes(post.rssLink)) result.set(post.rssLink, (result.get(post.rssLink) ?? 0) + 1)
            }
            return result
        },
        async listByLink(link) { return [...postRows.values()].filter(row => row.rssLink === link) },
        async listByIds(ids) { return [...postRows.values()].filter(row => ids.includes(row.id)) },
        async saveAll(input) {
            for (const post of input) {
                const existing = postRows.get(post.id)
                postRows.set(post.id, existing?.imageUrl && !post.imageUrl
                    ? new Post({ ...post, imageUrl: existing.imageUrl }) : post)
            }
        },
    }
    const subscriptions: SubscriptionRepository = {
        async listByUser(userId) { return [...subscriptionRows.values()].filter(row => row.userId === userId) },
        async listByLink(link) { return [...subscriptionRows.values()].filter(row => row.rssLink === link) },
        async find(userId, link) { return subscriptionRows.get(userKey(userId, link)) ?? null },
        async create(subscription) {
            const key = userKey(subscription.userId, subscription.rssLink)
            if (subscriptionRows.has(key)) throw new AlreadySubscribed()
            subscriptionRows.set(key, subscription)
        },
        async delete(userId, link) {
            const key = userKey(userId, link)
            const subscription = subscriptionRows.get(key)
            if (!subscription) throw new NotSubscribed()
            subscriptionRows.delete(key)
            return subscription
        },
    }
    const userPosts: UserPostRepository = {
        async find(userId, id) { return userPostRows.get(userKey(userId, id)) ?? null },
        async listByUserAndLink(userId, link) {
            return [...userPostRows.values()].filter(row => row.userId === userId && row.rssLink === link)
        },
        async countUnreadByLinks(userId, links) {
            const result = new Map<string, number>()
            for (const row of userPostRows.values()) {
                if (row.userId === userId && row.readState === "unread" && links.includes(row.rssLink)) {
                    result.set(row.rssLink, (result.get(row.rssLink) ?? 0) + 1)
                }
            }
            return result
        },
        async addMissing(input) {
            for (const row of input) {
                const key = userKey(row.userId, row.postId)
                if (!userPostRows.has(key)) userPostRows.set(key, row)
            }
        },
        async update(row) {
            const key = userKey(row.userId, row.postId)
            if (!userPostRows.has(key)) throw new Error("Cannot update a user post that has not been created")
            userPostRows.set(key, row)
        },
    }
    const users: UserRepository = {
        async findById(id) { return userRows.get(id) ?? null },
        async findByEmail(email) { return [...userRows.values()].find(user => user.email === email) ?? null },
        async save(user) { userRows.set(user.id, user) },
    }
    const transaction: Transaction = async work => {
        const snapshot = [new Map(sourceRows), new Map(postRows), new Map(subscriptionRows), new Map(userPostRows), new Map(userRows)] as const
        try {
            return await work()
        } catch (error) {
            ;[sourceRows, postRows, subscriptionRows, userPostRows, userRows] = snapshot
            throw error
        }
    }
    return { sources, posts, subscriptions, userPosts, users, transaction }
}

export function memoryAuthRepositories() {
    const { users, transaction: userTransaction } = memoryRepositories()
    let codes: SignInCode[] = []
    let sessions: Session[] = []
    const signInCodes: SignInCodeRepository = {
        async latest(email) {
            return codes.filter(code => code.email === email)
                .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0] ?? null
        },
        async invalidateUnused(email, usedAt) {
            codes = codes.map(code => code.email === email && !code.usedAt ? { ...code, usedAt } : code)
        },
        async insert(code) { codes.push({ ...code }) },
        async incrementAttempts(id) {
            codes = codes.map(code => code.id === id ? { ...code, attempts: code.attempts + 1 } : code)
        },
        async markUsed(id, usedAt) {
            const code = codes.find(code => code.id === id)
            if (!code || code.usedAt) return false
            codes = codes.map(code => code.id === id ? { ...code, usedAt } : code)
            return true
        },
        async delete(id) { codes = codes.filter(code => code.id !== id) },
    }
    const sessionRepository: SessionRepository = {
        async insert(session) { sessions.push({ ...session }) },
        async findActiveUserId(tokenHash, now) {
            return sessions.find(session => session.tokenHash === tokenHash && session.expiresAt.getTime() > now.getTime())?.userId ?? null
        },
        async delete(tokenHash) { sessions = sessions.filter(session => session.tokenHash !== tokenHash) },
    }
    const transaction: Transaction = work => userTransaction(async () => {
        const snapshot = { codes: codes.map(code => ({ ...code })), sessions: sessions.map(session => ({ ...session })) }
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
