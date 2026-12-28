import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import {
    skipWithoutElasticsearch,
    startTestPostIndex,
    type TestPostIndex,
} from "../support/elasticsearchContainer.js"
import { Client } from "./client.js"
import { realApi } from "./realApi.js"
import { scenarios, type Scenario } from "./scenarios.js"
import { searchScenarios } from "./searchScenarios.js"
import type { ApiUnderTest, World } from "./world.js"

/*
 * The web suites run against a stand-in for this API (`tests/stand-in/`), so
 * the stand-in is only worth what this comparison says it is: each scenario runs
 * on the real routes with PostgreSQL and on the stand-in, and their answers and
 * live events must be the same, up to generated ids and times. The real API is
 * right by definition; fix the stand-in when they differ.
 */

/** Outside this package's `rootDir`, so TypeScript must not follow the path. */
const STAND_IN = new URL(
    "../../../../../tests/stand-in/server.ts",
    import.meta.url,
)

async function standIn(world: World): Promise<ApiUnderTest> {
    const { standInFor } = (await import(STAND_IN.href)) as {
        standInFor(world: World): ApiUnderTest
    }
    return standInFor(world)
}

/** Runs the scenario on both; `elastic` gives the real one global search. */
function compare(
    { name, world, run }: Scenario,
    elastic?: () => TestPostIndex,
) {
    test(name, async (t) => {
        const real = new Client(await realApi(t, world, elastic?.()), world)
        const imitated = new Client(await standIn(world), world)
        await t.test("real API", () => run(real))
        await t.test("stand-in", () => run(imitated))
        await t.test("the same answers and live events", () => {
            assert.ok(real.steps.length > 0)
            for (const [index, step] of real.steps.entries())
                assert.deepEqual(imitated.steps[index], step)
            assert.equal(imitated.steps.length, real.steps.length)
        })
    })
}

for (const scenario of scenarios) compare(scenario)

describe("global search", { skip: skipWithoutElasticsearch() }, () => {
    let elastic: TestPostIndex
    before(async () => {
        elastic = await startTestPostIndex()
    })
    after(() => elastic?.close())
    for (const scenario of searchScenarios) compare(scenario, () => elastic)
})
