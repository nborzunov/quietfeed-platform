import fp from "fastify-plugin"
import {
    EVENT_NAMES,
    type AppEventMap,
    type EventName,
} from "../../domain/events/catalog.js"
import type { EventBus } from "../../domain/events/eventBus.js"
import { RedisEventBus } from "./redisEventBus.js"

declare module "fastify" {
    interface FastifyInstance {
        events: EventBus<AppEventMap>
    }
}

const known = new Set<string>(EVENT_NAMES)

export function isEventName(name: string): name is EventName {
    return known.has(name)
}

/**
 * Decorates `app.events`. Subscriptions end in `preClose`, before the server
 * stops accepting connections, so long-lived streams can finish and the
 * close does not wait on them.
 */
export const eventsPlugin = fp(
    async function eventsPlugin(fastify) {
        const bus = new RedisEventBus<AppEventMap>({
            publisher: fastify.redis.command,
            subscriber: fastify.redis.connect("subscriber"),
            log: fastify.log.child({ component: "events" }),
            isEventName,
        })
        fastify.decorate("events", bus)
        fastify.addHook("preClose", async () => {
            await bus.close()
        })
    },
    { name: "events", dependencies: ["redis"] },
)
