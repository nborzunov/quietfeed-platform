import type {
    EventBus,
    EventEnvelope,
    Unsubscribe,
} from "../../domain/events/eventBus.js"
import {
    eventAudience,
    type EventPayloads,
} from "../../domain/events/payloads.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"

export type RealtimeEvent = EventEnvelope<EventPayloads>

/** Why the hub ended a connection. */
export type RealtimeCloseReason = "shutdown" | "unavailable"

/** One open stream to a browser, as the hub sees it. */
export interface RealtimeSink {
    send(event: RealtimeEvent): void
    heartbeat(): void
    close(reason: RealtimeCloseReason): void
}

export class RealtimeUnavailable extends Error {
    constructor() {
        super("Live updates are unavailable right now")
    }
}

export interface RealtimeHubOptions {
    events: EventBus<EventPayloads>
    subscriptions: Pick<SubscriptionRepository, "listByUser">
    /** False while the event broker is down; open streams end so clients poll. */
    available: () => Promise<boolean>
    log: { warn(details: object, message: string): void }
    /** Heartbeat and broker check interval. */
    heartbeatMs?: number
    /** How old a user's Subscription list may get before it is reloaded. */
    audienceMaxAgeMs?: number
    /** Minimum gap between reloads triggered by an event naming an unknown Source. */
    audienceHintGapMs?: number
    now?: () => number
}

export const DEFAULT_HEARTBEAT_MS = 25_000
const DEFAULT_AUDIENCE_MAX_AGE_MS = 30_000
const DEFAULT_AUDIENCE_HINT_GAP_MS = 5_000

/** Connections of one user and the rssLinks of their active Subscriptions. */
type UserEntry = {
    sinks: Set<RealtimeSink>
    links: ReadonlySet<string>
    loadedAt: number
    loading?: Promise<void>
    hintedAt: number
}

/**
 * Fans bus events out to the streams open on this instance. It listens to the
 * bus once and routes each event by its audience: user events go to that
 * user's streams, Source refresh events to users subscribed to the Source.
 *
 * Subscription lists are kept per user, shared by their streams, and reloaded
 * when they get old, when `invalidate` is called, or when one of the user's own
 * events names a Source missing from the list (a Subscription made through
 * another instance). Routing an event never queries the database.
 */
export class RealtimeHub {
    readonly heartbeatMs: number
    #users = new Map<string, UserEntry>()
    #unsubscribe?: Unsubscribe
    #timer?: ReturnType<typeof setInterval>
    #closed = false
    #audienceMaxAgeMs: number
    #audienceHintGapMs: number
    #now: () => number

    constructor(private readonly options: RealtimeHubOptions) {
        this.heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
        this.#audienceMaxAgeMs =
            options.audienceMaxAgeMs ?? DEFAULT_AUDIENCE_MAX_AGE_MS
        this.#audienceHintGapMs =
            options.audienceHintGapMs ?? DEFAULT_AUDIENCE_HINT_GAP_MS
        this.#now = options.now ?? Date.now
    }

    /** Whether new streams can open (the broker is reachable and the hub is running). */
    async available(): Promise<boolean> {
        if (this.#closed) return false
        return this.options.available()
    }

    get connectionCount(): number {
        let count = 0
        for (const entry of this.#users.values()) count += entry.sinks.size
        return count
    }

    /**
     * Starts delivering the user's events to `sink`. Resolves with the function
     * that disconnects it once the user's Subscription list is loaded.
     */
    async connect(userId: string, sink: RealtimeSink): Promise<() => void> {
        if (this.#closed) throw new RealtimeUnavailable()
        this.#listen()
        let entry = this.#users.get(userId)
        if (!entry) {
            entry = {
                sinks: new Set(),
                links: new Set(),
                loadedAt: 0,
                hintedAt: -Infinity,
            }
            this.#users.set(userId, entry)
        }
        entry.sinks.add(sink)
        this.#startTimer()
        const disconnect = () => this.#disconnect(userId, sink)
        try {
            if (entry.loadedAt === 0) await this.#load(userId, entry)
        } catch (error) {
            disconnect()
            throw error
        }
        return disconnect
    }

    /** Reloads the user's Subscription list, for example after they subscribed. */
    invalidate(userId: string): void {
        const entry = this.#users.get(userId)
        if (entry) void this.#reload(userId, entry)
    }

    /** Ends every stream and stops listening. */
    close(reason: RealtimeCloseReason = "shutdown"): void {
        if (this.#closed) return
        this.#closed = true
        this.#unsubscribe?.()
        this.#closeAll(reason)
    }

    #listen() {
        if (this.#unsubscribe) return
        this.#unsubscribe = this.options.events.subscribeAll(this.#route, {
            onClose: () => this.close("shutdown"),
        })
    }

    #route = (event: RealtimeEvent) => {
        const audience = eventAudience(event.name, event.payload)
        if ("userId" in audience) {
            const entry = this.#users.get(audience.userId)
            if (!entry) return
            this.#noticeLinks(audience.userId, entry, event)
            for (const sink of entry.sinks) sink.send(event)
            return
        }
        for (const entry of this.#users.values()) {
            if (!entry.links.has(audience.rssLink)) continue
            for (const sink of entry.sinks) sink.send(event)
        }
    }

    /** A user event about a Source missing from the list means it is out of date. */
    #noticeLinks(userId: string, entry: UserEntry, event: RealtimeEvent) {
        const links = eventLinks(event)
        if (links.every((link) => entry.links.has(link))) return
        if (this.#now() - entry.hintedAt < this.#audienceHintGapMs) return
        entry.hintedAt = this.#now()
        void this.#reload(userId, entry)
    }

    async #load(userId: string, entry: UserEntry) {
        entry.loading ??= this.options.subscriptions
            .listByUser(userId)
            .then((subscriptions) => {
                entry.links = new Set(subscriptions.map((s) => s.rssLink))
                entry.loadedAt = this.#now()
            })
            .finally(() => {
                entry.loading = undefined
            })
        await entry.loading
    }

    async #reload(userId: string, entry: UserEntry) {
        try {
            await entry.loading
            await this.#load(userId, entry)
        } catch (error) {
            this.options.log.warn(
                { err: error, userId },
                "could not reload realtime audience",
            )
        }
    }

    #disconnect(userId: string, sink: RealtimeSink) {
        const entry = this.#users.get(userId)
        if (!entry) return
        entry.sinks.delete(sink)
        if (entry.sinks.size > 0) return
        this.#users.delete(userId)
        if (this.#users.size === 0) this.#stopTimer()
    }

    #startTimer() {
        if (this.#timer) return
        this.#timer = setInterval(() => void this.#tick(), this.heartbeatMs)
        this.#timer.unref?.()
    }

    #stopTimer() {
        clearInterval(this.#timer)
        this.#timer = undefined
    }

    async #tick() {
        let up: boolean
        try {
            up = await this.options.available()
        } catch {
            up = false
        }
        if (this.#closed) return
        if (!up) {
            this.#closeAll("unavailable")
            return
        }
        const now = this.#now()
        for (const [userId, entry] of this.#users) {
            for (const sink of entry.sinks) sink.heartbeat()
            if (now - entry.loadedAt >= this.#audienceMaxAgeMs)
                void this.#reload(userId, entry)
        }
    }

    #closeAll(reason: RealtimeCloseReason) {
        const entries = [...this.#users.values()]
        this.#users.clear()
        this.#stopTimer()
        for (const entry of entries)
            for (const sink of entry.sinks) sink.close(reason)
    }
}

/** Sources named by a user event. */
function eventLinks(event: RealtimeEvent): string[] {
    switch (event.name) {
        case "posts.discovered":
        case "userPost.changed":
            return [event.payload.rssLink]
        case "unread.changed":
            return event.payload.kind === "posts"
                ? event.payload.sources.map((source) => source.rssLink)
                : []
        default:
            return []
    }
}
