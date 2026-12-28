/** What the search job sees of the index after each run. */
export type SearchHealth = {
    /** `outdated`: built for older text rules, so it needs a rebuild. */
    index: "current" | "outdated" | "unavailable"
    /** How long the oldest waiting change has waited. */
    oldestSeconds: number
}

export type SearchProblem =
    "search_index_unavailable" | "search_index_behind" | "search_index_outdated"

const PATIENCE_MS = 10 * 60_000
const REPEAT_MS = 60 * 60_000

/**
 * Tells someone when search needs them. An outage fails no job and no health
 * check, so nothing else would. Short ones pass by themselves: only what lasts
 * 10 minutes is reported, and again every hour until it is over.
 */
export function searchWatch({
    now,
    report,
}: {
    now: () => number
    report: (problem: SearchProblem) => void
}): (health: SearchHealth) => void {
    let unavailableSince: number | undefined
    let last: { problem: SearchProblem; at: number } | undefined

    const problemIn = (health: SearchHealth): SearchProblem | undefined => {
        if (health.index === "unavailable") {
            unavailableSince ??= now()
            if (now() - unavailableSince >= PATIENCE_MS)
                return "search_index_unavailable"
        } else unavailableSince = undefined
        if (health.oldestSeconds * 1_000 > PATIENCE_MS)
            return health.index === "unavailable"
                ? "search_index_unavailable"
                : "search_index_behind"
        if (health.index === "outdated") return "search_index_outdated"
    }

    return (health) => {
        const problem = problemIn(health)
        if (!problem) {
            last = undefined
            return
        }
        if (last?.problem === problem && now() - last.at < REPEAT_MS) return
        last = { problem, at: now() }
        report(problem)
    }
}
