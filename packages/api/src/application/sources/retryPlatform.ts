import {
    retryTimes,
    type PlatformGroup,
} from "../../domain/sources/platformHealth.js"
import { Source } from "../../domain/sources/source.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { Transaction } from "../transaction.js"

export interface RetryPlatformDeps {
    sources: SourceRepository
    sourceHistories: SourceHistoryRepository
    transaction: Transaction
}

/**
 * Lets every unreachable Source of a platform be tried again, and every load
 * of older Posts that stopped as unreachable, spread over time. It only sets
 * when: the crawl and the reconciler do the work. Returns how many it changed.
 */
export async function retryPlatform(
    platform: PlatformGroup,
    deps: RetryPlatformDeps,
    now: Date,
): Promise<{ sources: number; olderPosts: number }> {
    const { sources, sourceHistories } = deps
    const changed = { sources: 0, olderPosts: 0 }

    const links = await sources.listUnreachable(platform)
    const checks = retryTimes(links.length, now)
    for (const [index, rssLink] of links.entries()) {
        const work = async () => {
            const source = await sources.findByLink(rssLink)
            // A reader's refresh reached it meanwhile, or it was erased.
            if (!source?.refresh.unreachable) return
            const { state } = source.refresh.triedAgain(checks[index]!)
            await sources.save(new Source({ ...source, refreshState: state }))
            changed.sources += 1
        }
        await (sources.serializeRefresh
            ? sources.serializeRefresh(rssLink, work, "automatic")
            : deps.transaction(work))
    }

    const stopped = await sourceHistories.listUnreachable(platform)
    const loads = retryTimes(stopped.length, now)
    for (const [index, rssLink] of stopped.entries())
        await deps.transaction(async () => {
            const history = await sourceHistories.lockForPage(rssLink)
            const next = history?.triedAgain(loads[index]!)
            if (!next) return
            await sourceHistories.save(next)
            changed.olderPosts += 1
        })
    return changed
}
