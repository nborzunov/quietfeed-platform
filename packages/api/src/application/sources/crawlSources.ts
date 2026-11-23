import { setTimeout as stagger } from "node:timers/promises"
import { Source } from "../../domain/sources/source.js"
import type { RefreshSourceDeps } from "./refreshSource.js"
import { refreshSource } from "./refreshSource.js"

export type CrawlSourcesDeps = RefreshSourceDeps

function yieldEventLoop(): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(resolve)
    })
}

export async function crawlSources(
    deps: CrawlSourcesDeps,
    options: {
        now?: Date
        /** Stops the crawl before the next Source, for example on shutdown. */
        signal?: AbortSignal
        onFeedError: (rssLink: string, error: unknown) => void
    },
): Promise<void> {
    const now = options.now ?? new Date()
    const sources = (await deps.sources.list()).sort((a, b) =>
        a.rssLink.localeCompare(b.rssLink),
    )

    for (const [index, original] of sources.entries()) {
        if (options.signal?.aborted) return
        const source = new Source({
            ...original,
            refreshState: original.refresh.dailyReset(now, index * 1000).state,
        })
        await yieldEventLoop()

        const subscribers = await deps.subscriptions.listByLink(source.rssLink)
        if (subscribers.length === 0) continue
        if (!source.refresh.canAttempt(now, "automatic")) continue

        try {
            await stagger(1000)
            await refreshSource(source.rssLink, deps, "automatic", now)
        } catch (error) {
            options.onFeedError(source.rssLink, error)
        }
    }
}
