import {
    type FailureFault,
    NEIGHBOURS_TRIED_WITHIN_MS,
} from "../../domain/sources/refreshPolicy.js"
import { neighbourLinks } from "../../domain/sources/sourceLink.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"

/**
 * Whether a failure counts towards unreachable. One of ours never does, nor
 * does any when the platform's other Sources were tried in the last day and
 * none could be read: the platform is down, changed or refuses us. Otherwise
 * the Source's own failure counts, and an unclear one does when `anyReached`
 * says that some Source was reached.
 */
export async function failureCounts(
    failure: { rssLink: string; fault: FailureFault; now: Date },
    sources: Pick<SourceRepository, "neighboursReadable">,
    anyReached: () => Promise<boolean>,
): Promise<boolean> {
    const { rssLink, fault, now } = failure
    if (fault === "ours") return false
    const links = neighbourLinks(rssLink)
    const readable =
        links &&
        (await sources.neighboursReadable(
            rssLink,
            links,
            new Date(now.getTime() - NEIGHBOURS_TRIED_WITHIN_MS),
        ))
    if (readable === false) return false
    return fault === "source" || (await anyReached())
}
