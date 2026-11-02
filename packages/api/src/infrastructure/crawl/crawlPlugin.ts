import type { FastifyPluginAsync } from "fastify"
import { crawlSources, type CrawlSourcesDeps } from "../../application/sources/crawlSources.js"

const CRAWL_EVERY_MS = 60 * 1000

export function crawlPlugin(deps: CrawlSourcesDeps): FastifyPluginAsync {
    return async (app) => {
        let stopped = false
        let running: Promise<void> | undefined

        const run = () => {
            if (stopped) return
            if (running) {
                app.log.info("skipping crawl because the previous run is still in progress")
                return
            }

            running = crawlSources(deps, {
                onFeedError(rssLink, error) {
                    app.log.error({ err: error, rssLink }, "feed fetch failed")
                },
            }).catch((error: unknown) => {
                app.log.error({ err: error }, "crawl failed")
            }).finally(() => {
                running = undefined
            })
        }

        const timer = setInterval(run, CRAWL_EVERY_MS)
        timer.unref()

        app.addHook("onClose", async () => {
            stopped = true
            clearInterval(timer)
            await running
        })
    }
}
