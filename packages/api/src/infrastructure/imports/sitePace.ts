import { setTimeout as sleep } from "node:timers/promises"
import { siteOf } from "../../domain/sources/site.js"

/** Spaces out what imports ask of one site, over every import this instance runs. */
export function sitePace(everyMs: number) {
    const free = new Map<string, number>()
    return async (link: string, signal: AbortSignal): Promise<void> => {
        const now = Date.now()
        for (const [site, at] of free) if (at <= now) free.delete(site)
        const site = siteOf(link)
        const turn = Math.max(free.get(site) ?? 0, now)
        free.set(site, turn + everyMs)
        if (turn > now) await sleep(turn - now, undefined, { signal })
    }
}
