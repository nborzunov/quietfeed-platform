import { randomUUID } from "node:crypto"
import { Digest } from "../../domain/digests/digest.js"
import { duePeriod } from "../../domain/digests/digestPeriod.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import { DIGEST_PREVIEW_TITLES } from "../../domain/notifications/notification.js"
import type { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { DeliveryLog } from "../delivery/deliveryDeps.js"
import type {
    CreateNotificationInput,
    NotificationRecord,
} from "../notifications/createNotification.js"
import type { Transaction } from "../transaction.js"

export interface DigestGenerationDeps {
    notificationSettings: Pick<
        NotificationSettingsRepository,
        "listDigestCandidates"
    >
    digests: Pick<DigestRepository, "create" | "findLatest">
    posts: Pick<PostRepository, "listDiscoveredWhileSubscribed">
    transaction: Transaction
    /** `app.notify`: records the Digest notification in our transaction, announces it after commit. */
    notify: {
        record(input: CreateNotificationInput): Promise<NotificationRecord>
        announce(record: NotificationRecord): Promise<void>
    }
    log: DeliveryLog
    now: () => Date
    newId?: () => string
}

/**
 * Builds the user's due Digest, if any. Idempotent: the Digest and its
 * notification commit together, and the unique (user, period start) constraint
 * makes a second run for the same period (a retried job, another instance)
 * store nothing. Returns the new Digest, or null when none was due, the period
 * was empty, or it already existed.
 */
export async function generateDueDigest(
    deps: DigestGenerationDeps,
    settings: NotificationSettings,
    latestPeriodEnd?: Date | null,
): Promise<Digest | null> {
    const now = deps.now()
    const latest =
        latestPeriodEnd === undefined
            ? await deps.digests.findLatest(settings.userId)
            : latestPeriodEnd && { periodEnd: latestPeriodEnd }
    const period = duePeriod({ settings, latest, now })
    if (!period) return null

    const posts = await deps.posts.listDiscoveredWhileSubscribed(
        settings.userId,
        period,
    )
    // Empty periods produce nothing; the next Digest still starts at the same point.
    if (posts.length === 0) return null

    const digest = new Digest({
        id: (deps.newId ?? randomUUID)(),
        userId: settings.userId,
        frequency: settings.digest.frequency,
        periodStart: period.start,
        periodEnd: period.end,
        createdAt: now,
        posts: posts.map((post) => ({
            postId: post.id,
            rssLink: post.rssLink,
        })),
    })
    const record = await deps.transaction(async () => {
        if (!(await deps.digests.create(digest))) return null
        return deps.notify.record({
            userId: digest.userId,
            target: {
                type: "digest",
                digestId: digest.id,
                postCount: digest.postCount,
                titles: posts
                    .slice(0, DIGEST_PREVIEW_TITLES)
                    .map((post) => post.title.trim()),
            },
        })
    })
    if (!record) return null
    await deps.notify.announce(record)
    return digest
}

/**
 * The per-minute digest tick: builds every due Digest. One user's failure is
 * logged and does not stop the others; the next tick retries it, because its
 * period stays due until a Digest covers it.
 */
export async function runDigestTick(
    deps: DigestGenerationDeps,
): Promise<{ created: number; failed: number }> {
    const users = await deps.notificationSettings.listDigestCandidates()
    let created = 0
    let failed = 0
    for (const { settings, latestPeriodEnd } of users) {
        try {
            if (await generateDueDigest(deps, settings, latestPeriodEnd))
                created++
        } catch (error) {
            failed++
            deps.log.warn(
                { err: error, userId: settings.userId },
                "digest generation failed",
            )
        }
    }
    return { created, failed }
}
