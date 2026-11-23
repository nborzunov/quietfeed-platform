import type {
    EventBus,
    EventEnvelope,
    SubscribeOptions,
} from "../../domain/events/eventBus.js"
import { LocalSubscribers, type HandlerErrorLog } from "./localSubscribers.js"

/** Single-process event bus for tests. Payloads pass through JSON like Redis. */
export class MemoryEventBus<M> implements EventBus<M> {
    readonly published: EventEnvelope<M>[] = []
    #subscribers: LocalSubscribers<M>

    constructor(onHandlerError: HandlerErrorLog = () => {}) {
        this.#subscribers = new LocalSubscribers<M>(onHandlerError)
    }

    async publish<N extends keyof M & string>(
        name: N,
        payload: M[N],
    ): Promise<void> {
        if (this.#subscribers.closed) throw new Error("The event bus is closed")
        const event = {
            name,
            payload: JSON.parse(JSON.stringify(payload ?? null)),
        } as EventEnvelope<M>
        this.published.push(event)
        this.#subscribers.dispatch(event)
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

    async close(): Promise<void> {
        this.#subscribers.close()
    }
}
