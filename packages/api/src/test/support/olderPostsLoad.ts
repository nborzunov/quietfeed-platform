/**
 * Test support: loads of older Posts, run page by page by the app's own job
 * handlers on the real queue.
 */
import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import {
    nextPageJob,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import {
    bullmqOlderPostsQueue,
    registerHistoryJobs,
} from "../../infrastructure/history/historyJobs.js"
import { olderPostsReaders } from "../../infrastructure/history/olderPostsReaders.js"
import { featuresOff } from "./featuresOff.js"
import { quietLog, testQueues, type TestQueues } from "./testQueues.js"
import { testStorage } from "./testStorage.js"

/** Attempts of a page job in tests; the app allows more, minutes apart. */
export const PAGE_ATTEMPTS = 3

/** The queue of older-Posts pages, retrying at once and starting pages without a pause. */
export function pageQueue(queues: TestQueues) {
    return {
        queue: bullmqOlderPostsQueue(queues.jobs, {
            attempts: PAGE_ATTEMPTS,
            backoffMs: 1,
        }),
        /** Pages waiting to run, the next one first. */
        waitingPages: async () =>
            (await queues.waiting<OlderPostsPageJob>("history")).map(
                (job) => job.data,
            ),
        /** Runs pages until none is left, or only `runs` attempts. */
        runPages: (deps: OlderPostsDeps, runs?: number) =>
            queues.work(
                (jobs) =>
                    registerHistoryJobs(jobs, deps, {
                        log: quietLog,
                        pagesPerSecond: 10_000,
                    }),
                { runs },
            ),
    }
}

/** A first Subscription's load of older Posts, its first page queued. */
export async function startLoad(
    rssLink: string,
    readers: OlderPostsReaders,
    startedAt = new Date("2026-12-31T12:00:00Z"),
) {
    const history = SourceHistory.start(rssLink, startedAt)
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: startedAt })],
        sourceHistories: [history],
    })
    const { queue, runPages } = pageQueue(await testQueues())
    const deps: OlderPostsDeps = {
        histories: store.sourceHistories,
        sources: store.sources,
        siteWaits: store.siteWaits,
        platformsOff: featuresOff.platformsOff,
        videoLengths: featuresOff.videoLengths,
        posts: store.posts,
        readers,
        queue,
        transaction: store.transaction,
        images: featuresOff.images,
        events: featuresOff.events,
        log: quietLog,
        now: () => startedAt,
    }
    await queue.enqueuePage(nextPageJob(history))
    return { store, run: (runs?: number) => runPages(deps, runs) }
}

/** `startLoad` against a recorded Source transport; `run` returns how many pages ran. */
export async function loadRecorded(rssLink: string, sources: typeof fetch) {
    const { store, run } = await startLoad(
        rssLink,
        olderPostsReaders({
            youtubeApiKey: undefined,
            spotify: undefined,
            fetchSource: sources,
            log: quietLog,
        }),
    )
    return { store, run: async () => (await run()).length }
}
