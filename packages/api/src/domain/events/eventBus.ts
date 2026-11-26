/** Stops a subscription. Calling it more than once is harmless. */
export type Unsubscribe = () => void

/** One published event, discriminated by `name`. */
export type EventEnvelope<M, N extends keyof M = keyof M> = {
    [K in N]: { name: K; payload: M[K] }
}[N]

export interface SubscribeOptions {
    /** Called once when the bus closes (for example on shutdown), so a stream can end. */
    onClose?: () => void
}

/**
 * Cross-instance publish/subscribe. Every instance receives every event,
 * including the instance that published it. Delivery is best effort: an event
 * published while a subscriber is disconnected is not replayed, so consumers
 * reconcile from stored state.
 */
export interface EventBus<M> {
    /** Rejects when the event cannot be handed to the broker. */
    publish<N extends keyof M & string>(name: N, payload: M[N]): Promise<void>
    subscribe<N extends keyof M & string>(
        name: N,
        handler: (payload: M[N]) => void,
        options?: SubscribeOptions,
    ): Unsubscribe
    /** Receives every event; suited to a per-connection fan-out filtered later. */
    subscribeAll(
        handler: (event: EventEnvelope<M>) => void,
        options?: SubscribeOptions,
    ): Unsubscribe
}
