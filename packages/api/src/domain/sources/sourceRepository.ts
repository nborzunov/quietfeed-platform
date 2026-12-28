import type { RefreshMode } from "./refreshPolicy.js"
import type { PlatformGroup } from "./platformHealth.js"
import type { PlatformName } from "./sourceLink.js"
import type { Source } from "./source.js"

/** A Source to check now, and the site it is on (`siteOf`). */
export type DueSource = { rssLink: string; site: string }

export interface SourceRepository {
    /**
     * Runs `work` while no other refresh of this Source runs, on any instance.
     * Only some refreshes run at once: one whose turn does not come in time
     * throws `RefreshesBusy` without having run.
     */
    serializeRefresh?<T>(
        rssLink: string,
        work: (overlapped?: boolean) => Promise<T>,
        mode: RefreshMode,
    ): Promise<T>
    /**
     * Call inside the subscribe transaction, before reading the Source's Posts.
     * Waits for a crawl of this Source that is storing Posts to commit, and keeps
     * the next one from storing any until this transaction ends. So a subscriber
     * either sees a crawl's Posts (and starts them read) or is seen by it (the
     * Posts are new after subscribing): a crawl overlapping a subscribe never
     * notifies the new subscriber about Posts that already existed.
     */
    lockForSubscribe(rssLink: string): Promise<Source | null>
    list(): Promise<Source[]>
    /**
     * Followed Sources whose next check is due, the longest overdue first;
     * popular ones count as due an hour earlier, so they go ahead but never
     * keep the others from their turn. Leaves out sites that asked for a
     * wait, and gives at most `perSite` of one site.
     */
    listDue(
        now: Date,
        options: { limit: number; perSite: number },
    ): Promise<DueSource[]>
    /**
     * Gives the due Sources of these platforms new times, spread by chance
     * over `withinMs` from `now`.
     */
    postponeDue(
        platforms: readonly PlatformName[],
        now: Date,
        withinMs: number,
    ): Promise<void>
    /** The links of the unreachable Sources of a platform (or `rss`). */
    listUnreachable(platform: PlatformGroup): Promise<string[]>
    /** Makes these due at `at`, those that would be due later. */
    bringForward(rssLinks: readonly string[], at: Date): Promise<void>
    listByLinks(rssLinks: string[]): Promise<Source[]>
    findByLink(rssLink: string): Promise<Source | null>
    save(source: Source): Promise<void>
    /** Whether any Source, `except` this one, was fetched successfully after `since`. */
    anyReachedSince(since: Date, except?: string): Promise<boolean>
    /**
     * Whether the last attempt of any other Source matching `links` (`*` is
     * any text) could be read, of those tried after `since`; undefined when
     * none was tried.
     */
    neighboursReadable(
        rssLink: string,
        links: readonly string[],
        since: Date,
    ): Promise<boolean | undefined>
}
