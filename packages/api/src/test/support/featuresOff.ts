import { noArchivedImages } from "../../application/images/archivedImages.js"
import { noImageArchive } from "../../application/images/imageArchive.js"
import type { NewPostsHook } from "../../application/notifications/newPostNotifications.js"
import type {
    OlderPostsHook,
    OlderPostsQueue,
} from "../../application/sources/olderPosts.js"
import { PlatformsOff } from "../../domain/sources/platformsOff.js"
import type { SourceHistoryState } from "../../domain/sources/sourceHistory.js"

const newPosts: NewPostsHook = {
    async record() {
        return { discovered: [], records: [] }
    },
    async announce() {},
}

const olderPosts: OlderPostsHook = {
    async record() {
        return undefined
    },
    async announce() {},
    async hurry() {
        return []
    },
    async retry() {},
}

const olderPostsQueue: OlderPostsQueue = {
    async enqueuePage() {},
    async hurryPage() {},
    async pageFailed() {
        return false
    },
}

/**
 * The features a use-case test does not look at, each one doing nothing. Spread
 * it first, so what the test does look at replaces its entry:
 * `{ ...featuresOff, ...storage, feeds }`. `app.test.ts` checks that the app
 * itself connects the real ones.
 */
export const featuresOff = {
    images: noImageArchive,
    /** Every link is a feed's own. */
    feedPages: {
        async feedsAt(link: string) {
            return { rssLink: link }
        },
    },
    archivedImages: noArchivedImages,
    newPosts,
    muteRules: {
        async listActive() {
            return []
        },
    },
    topics: {
        async holding() {
            return new Map<string, string[]>()
        },
    },
    /** Nobody can tell a Short whose link doesn't say it. */
    shorts: {
        async isShort() {
            return undefined
        },
    },
    /** Nobody says how long a YouTube video takes. */
    videoLengths: {
        async of() {
            return new Map<string, number>()
        },
    },
    olderPosts,
    sourceHistories: {
        async statesByLinks() {
            return new Map<string, SourceHistoryState>()
        },
        async find() {
            return null
        },
    },
    /** No platform tells us about new Posts. */
    noticeLeases: {
        async find() {
            return undefined
        },
    },
    siteWaits: {
        async hold() {},
        async heldUntil() {
            return undefined
        },
    },
    platformsOff: PlatformsOff.none,
    platformHealth: { async record() {} },
    events: { async publish() {} },
    emailQueue: {
        async enqueue() {
            return "queued" as const
        },
    },
    pushDevices: {
        async listByUsers() {
            return []
        },
    },
    pushQueue: { async enqueue() {} },
    olderPostsQueue,
    articleQueue: { async enqueueArticle() {} },
    log: { info() {}, warn() {} },
}
