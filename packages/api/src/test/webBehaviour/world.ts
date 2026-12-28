import type {
    EventPayloadName,
    EventPayloads,
} from "../../domain/events/payloads.js"
import type { TopicNode } from "../../domain/topics/topicTree.js"

/*
 * What both sides of the behaviour scenarios share: the starting state as plain
 * data, and the way to send a request. Type imports only: the web suites' stand-in
 * server (`tests/stand-in/`) loads this file too, under runners that cannot resolve
 * this package's `.js` specifiers.
 */

/** The one reader of a world. */
export const READER = { id: "ada", email: "ada@example.com" } as const

/** The VAPID public key both servers name; a real point, so a browser accepts it. */
export const PUSH_KEY =
    "BEFCbSCtw9_Wyf_t6peA4fMkcr83nojLuvjigiGmREGssNlYyeo8m56npnwFYbEcG3Q0fb6hICgoykL37JEAxBA"

export type WorldSource = {
    rssLink: string
    title?: string
    kind?: "video" | "podcast" | "posts"
    /** No crawl or preview has read it yet, so nobody can subscribe to it. */
    unfetched?: true
    lastFetchAt?: string
    /** When a reader last refreshed it, in epoch milliseconds. */
    manualAt?: number
    olderPosts?: "loading" | "complete" | "failed" | "unreachable"
}

export type WorldPost = {
    postId: string
    rssLink: string
    title?: string
    link?: string
    publishedAt?: string
    contentSnippet?: string
    content?: string
    /** When a crawl found it; absent for Posts stored before that was recorded. */
    foundAt?: string
    /** Published by the Source, but no crawl or refresh has stored it yet. */
    waiting?: true
    /** The reader's own state; read and in no collection by default. */
    unread?: true
    favoriteAt?: string
    laterAt?: string
    playback?: { position: number; duration: number }
    lengthSeconds?: number
}

export type WorldSubscription = {
    rssLink: string
    subscribedAt?: string
    notify?: boolean
    email?: boolean
    /** The Topic it sits in; the root by default. */
    topicId?: string
}

export type WorldNotification = {
    notificationId: string
    createdAt: string
    readAt?: string
    rssLink: string
} & (
    | { postId: string }
    /** A burst; the API stores one only for more than three Posts. */
    | { postIds: string[] }
)

export type World = {
    sources: WorldSource[]
    posts?: WorldPost[]
    /** The Sources the reader follows, in the order they followed them. */
    subscriptions?: WorldSubscription[]
    topics?: TopicNode[]
    notifications?: WorldNotification[]
    /** The global Email channel; on by default. */
    emailOff?: boolean
}

export type ApiRequest = {
    method: string
    path: string
    query?: Record<string, string>
    body?: Record<string, unknown>
}

export type ApiEvent = {
    [N in EventPayloadName]: { name: N; payload: EventPayloads[N] }
}[EventPayloadName]

/** A server under test: the real routes, or the stand-in. */
export type ApiUnderTest = {
    send(request: ApiRequest): Promise<{ status: number; body: unknown }>
    /** Every live event published so far. */
    events(): readonly ApiEvent[]
}
