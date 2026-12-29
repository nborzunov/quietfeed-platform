import type {
    NoticeLease,
    NoticeRequest,
} from "../../domain/sources/noticeLease.js"

/** Where a platform takes requests to be told about a Source's new Posts. */
export interface NoticeHub {
    /** The name the hub knows the Source by; undefined when it knows none. */
    topicOf(rssLink: string): string | undefined
    /**
     * Hands in a request, which the hub confirms later by asking us back.
     * Throws `HubUnavailable` when it takes none now.
     */
    ask(request: NoticeRequest, lease: NoticeLease): Promise<void>
    /** Whether the hub signed this message with the lease's secret. */
    signed(lease: NoticeLease, body: Uint8Array, signature: string): boolean
}

export class HubUnavailable extends Error {
    constructor(cause?: unknown) {
        super("The hub takes no requests now", { cause })
    }
}
