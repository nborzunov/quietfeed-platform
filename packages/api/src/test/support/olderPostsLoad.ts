/**
 * Test support: a first Subscription's load of older Posts, run page by page
 * through the real machinery against a recorded Source transport.
 */
import {
    loadOlderPostsPage,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { olderPostsReaders } from "../../infrastructure/history/olderPostsReaders.js"
import { testStorage } from "./testStorage.js"
import { featuresOff } from "./featuresOff.js"

/** A first Subscription's load of a recorded feed, through the older-Posts machinery. */
export async function loadRecorded(rssLink: string, sources: typeof fetch) {
    const startedAt = new Date("2026-12-31T12:00:00Z")
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: startedAt })],
        sourceHistories: [SourceHistory.start(rssLink, startedAt)],
    })
    const queued: OlderPostsPageJob[] = [
        { rssLink, load: startedAt.getTime(), page: 0 },
    ]
    const quiet = { debug() {}, info() {}, warn() {}, error() {} }
    const deps: OlderPostsDeps = {
        histories: store.sourceHistories,
        posts: store.posts,
        readers: olderPostsReaders({
            youtubeApiKey: undefined,
            spotify: undefined,
            fetchSource: sources,
            log: quiet,
        }),
        queue: {
            async enqueuePage(page) {
                queued.push(page)
            },
            async hurryPage() {},
            async pageFailed() {
                return false
            },
        },
        transaction: store.transaction,
        images: featuresOff.images,
        events: featuresOff.events,
        log: quiet,
        now: () => startedAt,
    }
    const run = async () => {
        let pages = 0
        while (queued.length > 0) {
            await loadOlderPostsPage(queued.shift()!, deps)
            pages++
        }
        return pages
    }
    return { store, run }
}
