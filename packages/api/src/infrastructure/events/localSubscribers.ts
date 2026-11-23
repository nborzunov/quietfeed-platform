import type {
    EventEnvelope,
    SubscribeOptions,
    Unsubscribe,
} from "../../domain/events/eventBus.js"

type Subscriber<M> = {
    name: (keyof M & string) | undefined
    handler: (event: EventEnvelope<M>) => void
    onClose?: () => void
}

export type HandlerErrorLog = (error: unknown, eventName: string) => void

/** In-process subscriber registry shared by the event bus implementations. */
export class LocalSubscribers<M> {
    #subscribers = new Set<Subscriber<M>>()
    #closed = false

    constructor(private readonly onHandlerError: HandlerErrorLog) {}

    get closed(): boolean {
        return this.#closed
    }

    add(
        name: (keyof M & string) | undefined,
        handler: (event: EventEnvelope<M>) => void,
        options?: SubscribeOptions,
    ): Unsubscribe {
        if (this.#closed) {
            options?.onClose?.()
            return () => {}
        }
        const subscriber: Subscriber<M> = {
            name,
            handler,
            onClose: options?.onClose,
        }
        this.#subscribers.add(subscriber)
        return () => {
            this.#subscribers.delete(subscriber)
        }
    }

    dispatch(event: EventEnvelope<M>): void {
        for (const subscriber of [...this.#subscribers]) {
            if (subscriber.name !== undefined && subscriber.name !== event.name)
                continue
            try {
                subscriber.handler(event)
            } catch (error) {
                this.onHandlerError(error, String(event.name))
            }
        }
    }

    /** Ends every subscription and tells each subscriber once. */
    close(): void {
        if (this.#closed) return
        this.#closed = true
        const subscribers = [...this.#subscribers]
        this.#subscribers.clear()
        for (const subscriber of subscribers) {
            try {
                subscriber.onClose?.()
            } catch (error) {
                this.onHandlerError(error, "close")
            }
        }
    }
}
