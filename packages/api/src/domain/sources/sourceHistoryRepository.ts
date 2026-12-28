import type { PlatformGroup } from "./platformHealth.js"
import type { PlatformName } from "./sourceLink.js"
import type { SourceHistory, SourceHistoryState } from "./sourceHistory.js"

export interface SourceHistoryRepository {
    /** Stores a new load unless the Source already has one; true when stored. */
    start(history: SourceHistory): Promise<boolean>
    find(rssLink: string): Promise<SourceHistory | null>
    /**
     * Call inside the page transaction: reads the load and locks it until the
     * transaction ends, so two runs of one page cannot both store it. Locks
     * the Source row (key share) before it, in the order account erasure uses.
     */
    lockForPage(rssLink: string): Promise<SourceHistory | null>
    save(history: SourceHistory): Promise<void>
    /**
     * Loads still in progress, oldest update first, without those of the
     * platforms `except`.
     */
    listLoading(
        limit: number,
        except: readonly PlatformName[],
    ): Promise<SourceHistory[]>
    /**
     * Failed loads that last failed at or before `failedBefore`, oldest first,
     * without those of the platforms `except`.
     */
    listFailedBefore(
        failedBefore: Date,
        limit: number,
        except: readonly PlatformName[],
    ): Promise<SourceHistory[]>
    /** The links of a platform's (or `rss`) loads that stopped as unreachable. */
    listUnreachable(platform: PlatformGroup): Promise<string[]>
    /** The loads in progress among these Sources. */
    listLoadingOf(rssLinks: string[]): Promise<SourceHistory[]>
    statesByLinks(rssLinks: string[]): Promise<Map<string, SourceHistoryState>>
}
