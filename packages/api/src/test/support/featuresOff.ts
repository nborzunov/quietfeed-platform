import { noArchivedImages } from "../../application/images/archivedImages.js"
import { noImageArchive } from "../../application/images/imageArchive.js"
import type { NewPostsHook } from "../../application/notifications/newPostNotifications.js"
import type { OlderPostsHook } from "../../application/sources/olderPosts.js"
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
}

/**
 * The features a use-case test does not look at, each one doing nothing. Spread
 * it first, so what the test does look at replaces its entry:
 * `{ ...featuresOff, ...storage, feeds }`. `app.test.ts` checks that the app
 * itself connects the real ones.
 */
export const featuresOff = {
    images: noImageArchive,
    archivedImages: noArchivedImages,
    newPosts,
    olderPosts,
    sourceHistories: {
        async statesByLinks() {
            return new Map<string, SourceHistoryState>()
        },
    },
    events: { async publish() {} },
    log: { info() {}, warn() {} },
}
