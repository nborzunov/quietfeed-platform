import type { EventBus } from "../../domain/events/eventBus.js"
import type {
    EventPayloads,
    RefreshStateView,
} from "../../domain/events/payloads.js"
import {
    RefreshPolicy,
    type RefreshState,
} from "../../domain/sources/refreshPolicy.js"

export type RefreshEvents = Pick<EventBus<EventPayloads>, "publish">

/**
 * What readers see of a failed refresh: a stable code, never the stored error
 * text (it can hold provider statuses or network details).
 */
export type RefreshErrorCode =
    "source-removed" | "source-unavailable" | "source-unreachable"

export function refreshErrorCode(
    state: RefreshState,
): RefreshErrorCode | undefined {
    if (state.error === undefined) return undefined
    // Removed says more than unreachable: it may have moved or closed.
    if (state.removed) return "source-removed"
    return new RefreshPolicy(state).unreachable
        ? "source-unreachable"
        : "source-unavailable"
}

/** The part of the refresh state readers see, as in `GET /feed`. */
export function refreshStateView(state: RefreshState): RefreshStateView {
    const error = refreshErrorCode(state)
    return {
        ...(state.retryAt !== undefined ? { retryAt: state.retryAt } : {}),
        ...(error !== undefined ? { error } : {}),
        // An unreachable Source has no next automatic refresh.
        ...(state.dueAt !== undefined && !new RefreshPolicy(state).unreachable
            ? { dueAt: state.dueAt }
            : {}),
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
