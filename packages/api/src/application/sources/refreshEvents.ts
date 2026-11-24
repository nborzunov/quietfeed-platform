import type { EventBus } from "../../domain/events/eventBus.js"
import type {
    EventPayloads,
    RefreshStateView,
} from "../../domain/events/payloads.js"
import type { RefreshState } from "../../domain/sources/refreshPolicy.js"

export type RefreshEvents = Pick<EventBus<EventPayloads>, "publish">

/** The part of the refresh state readers see, as in `GET /feed`. */
export function refreshStateView(state: RefreshState): RefreshStateView {
    return {
        ...(state.retryAt !== undefined ? { retryAt: state.retryAt } : {}),
        ...(state.error !== undefined ? { error: state.error } : {}),
        ...(state.dueAt !== undefined ? { dueAt: state.dueAt } : {}),
        ...(state.manualAt !== undefined ? { manualAt: state.manualAt } : {}),
    }
}

/**
 * Tells every subscriber of a Source that a refresh started or finished, whoever
 * ran it (a reader or the crawler). Never throws; clients also poll.
 */
export async function publishRefreshState(
    events: RefreshEvents | undefined,
    rssLink: string,
    status: "refreshing" | "succeeded" | "failed",
    source: { refresh: { state: RefreshState }; lastFetchAt?: Date } | null,
): Promise<void> {
    if (!events) return
    const lastFetchAt =
        source?.lastFetchAt && source.lastFetchAt.getTime() > 0
            ? source.lastFetchAt.toISOString()
            : undefined
    try {
        await events.publish("source.refreshState", {
            rssLink,
            status,
            refresh: refreshStateView(source?.refresh.state ?? {}),
            ...(lastFetchAt ? { lastFetchAt } : {}),
        })
    } catch {
        // Best effort.
    }
}
