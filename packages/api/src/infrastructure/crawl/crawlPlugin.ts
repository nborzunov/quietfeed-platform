import type { FastifyPluginAsync } from "fastify"
import {
    crawlSources,
    type CrawlSourcesDeps,
} from "../../application/sources/crawlSources.js"

export const CRAWL_SCHEDULE_ID = "crawl.run"
export const DEFAULT_CRAWL_EVERY_MS = 60 * 1000

export interface CrawlPluginOptions {
    everyMs?: number
}

/**
 * Crawls every subscribed Source on a BullMQ job scheduler. Each tick is one
 * job taken by one instance, and global concurrency 1 keeps a slow crawl from
 * overlapping the next tick on another instance.
 */
export function crawlPlugin(
    deps: CrawlSourcesDeps,
    options: CrawlPluginOptions = {},
): FastifyPluginAsync {
    return async (app) => {
        app.jobs.configureQueue("crawl", {
            concurrency: 1,
            globalConcurrency: 1,
        })
        app.jobs.handle("crawl.run", async (job, { signal }) => {
            await crawlSources(deps, {
                signal,
                onFeedError(rssLink, error) {
                    app.log.error(
                        { err: error, rssLink, jobId: job.id },
                        "feed fetch failed",
                    )
                },
            })
        })
        app.jobs.schedule({
            id: CRAWL_SCHEDULE_ID,
            jobName: "crawl.run",
            every: options.everyMs ?? DEFAULT_CRAWL_EVERY_MS,
        })
    }
}
