import type { Redis } from "ioredis"
import type {
    EventBus,
    EventEnvelope,
    SubscribeOptions,
} from "../../domain/events/eventBus.js"
import { LocalSubscribers } from "./localSubscribers.js"

export const EVENT_CHANNEL = "media-crawler:events"

export interface RedisEventBusLog {
    error(details: object, message: string): void
}

export interface RedisEventBusOptions<M> {
    /** Fail-fast connection used for PUBLISH. */
    publisher: Redis
    /** Dedicated connection that only listens; ioredis resubscribes after reconnecting. */
    subscriber: Redis
    log: RedisEventBusLog
    channel?: string
    /** Drops messages whose name is not known to this build. */
    isEventName?: (name: string) => name is keyof M & string
    /** Validates a payload read from Redis; throws to drop the message. */
    parsePayload?: <N extends keyof M & string>(
        name: N,
        payload: unknown,
    ) => M[N]
}

/**
 * Event bus over one Redis pub/sub channel. Each instance subscribes once and
 * fans events out to its local subscribers, so every instance sees every event.
 */
export class RedisEventBus<M> implements EventBus<M> {
    #subscribers: LocalSubscribers<M>
    #channel: string
    #ready: Promise<void>

    constructor(private readonly options: RedisEventBusOptions<M>) {
        this.#channel = options.channel ?? EVENT_CHANNEL
        this.#subscribers = new LocalSubscribers<M>((error, eventName) => {
            options.log.error(
                { err: error, eventName },
                "event subscriber failed",
            )
        })
        options.subscriber.on("message", this.#onMessage)
        this.#ready = options.subscriber
            .subscribe(this.#channel)
            .then(() => undefined)
            .catch((error: unknown) => {
                options.log.error({ err: error }, "event subscription failed")
            })
    }

    /** Resolves once this instance listens on the channel. */
    ready(): Promise<void> {
        return this.#ready
    }

    #onMessage = (channel: string, message: string) => {
        if (channel !== this.#channel) return
        let event: { name?: unknown; payload?: unknown }
        try {
            event = JSON.parse(message)
        } catch (error) {
            this.options.log.error({ err: error }, "unreadable event dropped")
            return
        }
        if (typeof event.name !== "string") return
        if (this.options.isEventName && !this.options.isEventName(event.name))
            return
        if (this.options.parsePayload) {
            try {
                event.payload = this.options.parsePayload(
                    event.name as keyof M & string,
                    event.payload,
                )
            } catch (error) {
                this.options.log.error(
                    { err: error, eventName: event.name },
                    "invalid event payload dropped",
                )
                return
            }
        }
        this.#subscribers.dispatch(event as EventEnvelope<M>)
    }

    async publish<N extends keyof M & string>(
        name: N,
        payload: M[N],
    ): Promise<void> {
        if (this.#subscribers.closed) throw new Error("The event bus is closed")
        await this.options.publisher.publish(
            this.#channel,
            JSON.stringify({ name, payload: payload ?? null }),
        )
    }

    subscribe<N extends keyof M & string>(
        name: N,
        handler: (payload: M[N]) => void,
        options?: SubscribeOptions,
    ) {
        return this.#subscribers.add(
            name,
            (event) => handler(event.payload as M[N]),
            options,
        )
    }

    subscribeAll(
        handler: (event: EventEnvelope<M>) => void,
        options?: SubscribeOptions,
    ) {
        return this.#subscribers.add(undefined, handler, options)
    }

    /** Ends local subscriptions (calling their `onClose`) and stops listening. */
    async close(): Promise<void> {
        this.#subscribers.close()
        this.options.subscriber.off("message", this.#onMessage)
        if (this.options.subscriber.status === "ready") {
            await this.options.subscriber
                .unsubscribe(this.#channel)
                .catch(() => undefined)
        }
    }
}
