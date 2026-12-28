import assert from "node:assert/strict"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { hoursAfter, PAST, source, storageScenario } from "./storageScenario.js"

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

storageScenario(
    "a platform's Sources are judged by their last attempt, and an alert is claimed once",
    async ({ open }) => {
        const tried = (name: string, hours: number, error?: string) =>
            new Source({
                rssLink: `https://t.me/s/${name}`,
                lastFetchAt: PAST,
                refreshState: {
                    attemptAt: hoursAfter(PAST, hours).getTime(),
                    error,
                },
            })
        const { platformHealth } = await open({
            sources: [
                tried("works", 3),
                tried("fails", 3, "403"),
                tried("long_ago", 1, "403"),
                source("https://example.com/feed"),
            ],
        })
        assert.deepEqual(
            await platformHealth.attemptsSince(hoursAfter(PAST, 2)),
            [{ platform: "telegram", tried: 2, failed: 1 }],
        )
        const claim = (hours: number) =>
            platformHealth.claimAlert(
                "telegram",
                hoursAfter(PAST, hours),
                hoursAfter(PAST, hours - 6),
            )
        assert.deepEqual(
            [await claim(0), await claim(5), await claim(6), await claim(7)],
            [true, false, true, false],
        )
        const others = await Promise.all(
            [0, 1, 2].map(() =>
                platformHealth.claimAlert("vimeo", PAST, hoursAfter(PAST, -6)),
            ),
        )
        assert.equal(others.filter(Boolean).length, 1)
    },
)

storageScenario(
    "unreachable Sources and loads are listed by platform, and loads leave out platforms",
    async ({ open }) => {
        const [channel, other, site] = [
            "https://t.me/s/channel",
            "https://t.me/s/other",
            "https://example.com/feed",
        ] as [string, string, string]
        const stored = (rssLink: string, automaticFailures: number) =>
            new Source({
                rssLink,
                lastFetchAt: PAST,
                refreshState: { automaticFailures },
            })
        const { sources, sourceHistories } = await open({
            sources: [stored(channel, 14), stored(other, 13), stored(site, 14)],
            sourceHistories: [
                [channel, "unreachable"] as const,
                [other, "loading"] as const,
                [site, "failed"] as const,
            ].map(
                ([rssLink, state]) =>
                    new SourceHistory({
                        rssLink,
                        state,
                        pages: 0,
                        loaded: 0,
                        startedAt: PAST,
                        updatedAt: PAST,
                    }),
            ),
        })
        assert.deepEqual(await sources.listUnreachable("telegram"), [channel])
        assert.deepEqual(await sources.listUnreachable("rss"), [site])
        assert.deepEqual(await sourceHistories.listUnreachable("telegram"), [
            channel,
        ])
        assert.deepEqual(await sourceHistories.listUnreachable("rss"), [])

        const loading = await sourceHistories.listLoading(9, ["vimeo"])
        assert.deepEqual(
            loading.map((history) => history.rssLink),
            [other],
        )
        assert.deepEqual(await sourceHistories.listLoading(9, ["telegram"]), [])
        const failed = await sourceHistories.listFailedBefore(PAST, 9, [
            "telegram",
        ])
        assert.deepEqual(
            failed.map((history) => history.rssLink),
            [site],
        )
    },
)
