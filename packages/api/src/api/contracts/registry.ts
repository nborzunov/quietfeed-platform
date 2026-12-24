import type { z } from "zod"
import * as contracts from "./index.js"

/** One route's contract, as code that works with any of them sees it. */
export type RouteContract = {
    method: string
    url: string
    schema: { response: Readonly<Record<number, z.ZodType>> }
}

function isRouteContract(value: unknown): value is RouteContract {
    // Zod schemas are exported too; some have a `url` method.
    return (
        typeof value === "object" &&
        value !== null &&
        "url" in value &&
        typeof value.url === "string"
    )
}

/** Every contract the index exports: one per route the web app calls. */
export const routeContracts: readonly RouteContract[] = (
    Object.values(contracts) as unknown[]
).filter(isRouteContract)
