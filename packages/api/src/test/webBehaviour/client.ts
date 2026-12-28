import type { ApiEvent, ApiUnderTest, World } from "./world.js"
import { READER } from "./world.js"

/** An answer's JSON; scenarios read the fields they are about. */
type Json = any

/** One request with everything it caused, in a form two servers can share. */
export type Step = {
    request: unknown
    status: number
    body: unknown
    events: unknown[]
}

/** The web client's way to call an API: `/feed` routes name their reader. */
export class Client {
    readonly steps: Step[] = []
    readonly #api: ApiUnderTest
    readonly #normalise: (value: unknown) => unknown

    constructor(api: ApiUnderTest, world: World) {
        this.#api = api
        this.#normalise = normaliser(world)
    }

    /** Sends a request, records it and answers with the JSON of a success. */
    async ok(route: string, input: Record<string, unknown> = {}) {
        const { status, body } = await this.#send(route, input)
        if (status !== 200)
            throw new Error(
                `${route} answered ${status}: ${JSON.stringify(body)}`,
            )
        return body as Json
    }

    /** Sends a request the API should refuse: its status and code. */
    async refused(route: string, input: Record<string, unknown> = {}) {
        const { status, body } = await this.#send(route, input)
        return `${status} ${(body as Json).error}`
    }

    async #send(route: string, input: Record<string, unknown>) {
        const [method, path] = route.split(" ") as [string, string]
        const all = path.startsWith("/feed")
            ? { userId: READER.id, ...input }
            : input
        const inQuery =
            method === "GET" || (path === "/feed" && method === "DELETE")
        const before = this.#api.events().length
        const answer = await this.#api.send({
            method,
            path,
            ...(inQuery
                ? { query: all as Record<string, string> }
                : Object.keys(all).length > 0
                  ? { body: all }
                  : {}),
        })
        this.steps.push({
            request: this.#normalise({ method, path: path.split("/"), input }),
            status: answer.status,
            body: this.#normalise(answer.body),
            events: this.#api
                .events()
                .slice(before)
                .map((event: ApiEvent) => this.#normalise(event)),
        })
        return answer
    }
}

/** Fields whose values each server makes up: moments, generated ids and cursors. */
const MOMENTS = new Set([
    "createdAt",
    "dueAt",
    "expiresAt",
    "favoriteAt",
    "foundBefore",
    "laterAt",
    "lastFetchAt",
    "latestPostAt",
    "manualAt",
    "readAt",
    "subscribedAt",
])
const NAMES = new Set([
    "batchId",
    "cursor",
    "deviceId",
    "endCursor",
    "nextCursor",
    "notificationId",
    "revision",
    "ruleId",
])
/** Lists the API sends in no particular order. */
const UNORDERED = new Set([
    "feeds",
    "loading",
    "postIds",
    "rssLinks",
    "sources",
])

/**
 * Replaces what may differ between two correct servers: a moment that is not in
 * the world becomes "now", and a generated name becomes its order of
 * appearance, so two equal names stay equal. Everything else must match.
 */
function normaliser(world: World): (value: unknown) => unknown {
    const given = new Set<unknown>()
    JSON.stringify(world, (_key, value) => {
        given.add(value)
        return value
    })
    const names = new Map<unknown, string>()
    const nameOf = (value: unknown) => {
        if (!names.has(value)) names.set(value, `name ${names.size + 1}`)
        return names.get(value)
    }
    const visit = (value: unknown, key = ""): unknown => {
        if (Array.isArray(value)) {
            const items = inTreeOrder(value).map((item) => visit(item))
            return UNORDERED.has(key)
                ? items.sort((a, b) =>
                      JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
                  )
                : items
        }
        if (typeof value === "object" && value !== null)
            return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [
                    key,
                    visit(item, key),
                ]),
            )
        if (value === null || value === undefined || given.has(value))
            return value
        if (MOMENTS.has(key)) return "now"
        if (names.has(value)) return names.get(value)
        // A Topic the scenario created: its id is a new UUID, or a number.
        if (NAMES.has(key) || TOPIC_ID.test(key)) return nameOf(value)
        return value
    }
    return (value) => visit(value)
}
const TOPIC_ID = /^(id|parentId|topicId)$/

/**
 * Topics and places carry their order within a level (`position`); the order
 * between levels means nothing.
 */
function inTreeOrder(items: unknown[]): unknown[] {
    type Placed = { position: number; name?: string; rssLink?: string }
    const placed = items as Placed[]
    if (typeof placed[0]?.position !== "number") return items
    const label = (item: Placed) => item.name ?? item.rssLink ?? ""
    return placed.toSorted(
        (a, b) => a.position - b.position || (label(a) < label(b) ? -1 : 1),
    )
}
