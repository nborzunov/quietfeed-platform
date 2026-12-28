import { setTimeout as pause } from "node:timers/promises"
import { OFF_SOURCES_SPREAD_MS } from "../../domain/sources/platformsOff.js"
import type { DueSource } from "../../domain/sources/sourceRepository.js"
import type { RefreshSourceDeps } from "./refreshSource.js"
import { refreshSource } from "./refreshSource.js"

export type CrawlSourcesDeps = RefreshSourceDeps

/** Sources checked at once, each on a site of its own (owner decision, #134). */
export const SITES_AT_ONCE = 8
/** A site rests this long between two of its Sources. */
const SITE_REST_MS = 1000
/** Due Sources read at a time. */
const DUE_AT_A_TIME = { limit: 500, perSite: 10 }
/**
 * A Source still due after its check, because storing the outcome failed, is
 * left alone this long, so it cannot keep the sweep busy.
 */
const TRIED_AGAIN_AFTER_MS = 5 * 60 * 1000

export interface CrawlOptions {
    clock?: () => Date
    /** Stops the crawl before the next Source, for example on shutdown. */
    signal?: AbortSignal
    onFeedError: (rssLink: string, error: unknown) => void
    sitesAtOnce?: number
    siteRestMs?: number
}

/**
 * Checks every due Source that someone follows, until none is left: several
 * at once, but never two of one site, so a slow site holds up only its own.
 * Those of a platform that is off are given a later time instead.
 */
export async function crawlSources(
    deps: CrawlSourcesDeps,
    options: CrawlOptions,
): Promise<void> {
    const { signal, onFeedError } = options
    const clock = options.clock ?? (() => new Date())
    const sitesAtOnce = options.sitesAtOnce ?? SITES_AT_ONCE
    const siteRestMs = options.siteRestMs ?? SITE_REST_MS
    // Before a site, with its rests, can use up its share of the list.
    const readDueEveryMs = (DUE_AT_A_TIME.perSite * siteRestMs) / 2
    const checking = new Set<Promise<void>>()
    const resting = new Set<Promise<void>>()
    /** Sites whose Source is being checked, or that rest after one. */
    const busy = new Set<string>()
    const tried = new Map<string, number>()
    let due: DueSource[] = []
    let readAt = -Infinity

    const takeNext = () => {
        const index = due.findIndex(({ site }) => !busy.has(site))
        return index < 0 ? undefined : due.splice(index, 1)[0]
    }
    const readDue = async () => {
        const now = clock()
        for (const [rssLink, at] of tried)
            if (now.getTime() - at >= TRIED_AGAIN_AFTER_MS)
                tried.delete(rssLink)
        await deps.sources.postponeDue(
            deps.platformsOff.names,
            now,
            OFF_SOURCES_SPREAD_MS,
        )
        const listed = await deps.sources.listDue(now, DUE_AT_A_TIME)
        readAt = performance.now()
        due = listed.filter(({ rssLink }) => !tried.has(rssLink))
    }
    const rest = async (site: string) => {
        // A shutdown does not wait for it.
        await pause(siteRestMs, undefined, { signal }).catch(() => {})
        busy.delete(site)
    }
    const check = async ({ rssLink, site }: DueSource) => {
        const now = clock()
        tried.set(rssLink, now.getTime())
        try {
            await refreshSource(rssLink, deps, "automatic", now)
        } catch (error) {
            onFeedError(rssLink, error)
        }
        kept(resting, rest(site))
    }

    try {
        while (!signal?.aborted) {
            if (checking.size >= sitesAtOnce) {
                await Promise.race(checking)
                continue
            }
            let next =
                performance.now() - readAt < readDueEveryMs
                    ? takeNext()
                    : undefined
            if (!next) {
                await readDue()
                next = takeNext()
            }
            if (next && !signal?.aborted) {
                busy.add(next.site)
                kept(checking, check(next))
            } else if (busy.size > 0)
                await Promise.race([...checking, ...resting])
            else break
        }
    } finally {
        // Also when the due Sources could not be read: the next crawl must not
        // start beside these checks.
        await Promise.all(checking)
        await Promise.all(resting)
    }
}

/** Holds a promise in the set until it settles. */
function kept(set: Set<Promise<void>>, work: Promise<void>): void {
    const held = work.finally(() => set.delete(held))
    set.add(held)
}
