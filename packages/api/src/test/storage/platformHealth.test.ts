import assert from "node:assert/strict"
import { hoursAfter, PAST, storageScenario } from "./storageScenario.js"

storageScenario(
    "refreshes are counted by platform and result, and forgotten by the hour",
    async ({ open }) => {
        const { platformHealth } = await open()
        await Promise.all(
            [0, 0.5, 0.9].map((hours) =>
                platformHealth.record(
                    "telegram",
                    "blocked",
                    hoursAfter(PAST, hours),
                ),
            ),
        )
        await platformHealth.record("telegram", "blocked", hoursAfter(PAST, 3))
        await platformHealth.record("rss", "worked", hoursAfter(PAST, 3))
        const counts = async (hours: number) =>
            (await platformHealth.countsSince(hoursAfter(PAST, hours))).sort(
                (a, b) => a.platform.localeCompare(b.platform),
            )
        const rss = { platform: "rss", result: "worked", refreshes: 1 }
        const telegram = { platform: "telegram", result: "blocked" }
        assert.deepEqual(await counts(-1), [rss, { ...telegram, refreshes: 4 }])
        assert.deepEqual(await counts(1), [rss, { ...telegram, refreshes: 1 }])
        await platformHealth.forgetBefore(hoursAfter(PAST, 2))
        assert.deepEqual(await counts(-1), [rss, { ...telegram, refreshes: 1 }])
    },
)
