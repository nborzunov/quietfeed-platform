import assert from "node:assert/strict"
import type { ImportRun } from "../../domain/imports/importRun.js"
import { TopicTree } from "../../domain/topics/topicTree.js"
import { testUser } from "../support/testUser.js"
import { hoursAfter, PAST, storageScenario } from "./storageScenario.js"

const run = (id: string, userId: string, topicId: string | null = null) =>
    ({
        id,
        userId,
        round: 0,
        startedAt: PAST,
        entries: ["a", "b", "c"].map((name, position) => ({
            position,
            link: `https://${name}.example/feed`,
            topicId,
        })),
    }) satisfies ImportRun

storageScenario(
    "a reader has one import run, whose feeds wait in file order until each has its outcome",
    async ({ open, id }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const { importRuns } = await open({
            users: [testUser(ada), testUser(grace)],
        })
        assert.equal(await importRuns.find(ada), null)
        await importRuns.replace(run("old", ada))
        await importRuns.replace(run("new", ada))
        await importRuns.replace(run("hers", grace))
        assert.deepEqual(await importRuns.find(ada), run("new", ada))
        assert.equal(await importRuns.nextWaiting("old"), null)

        assert.equal((await importRuns.nextWaiting("new"))?.position, 0)
        await importRuns.record("new", 0, { outcome: "subscribed" })
        await importRuns.record("new", 1, {
            outcome: "failed",
            error: "not-a-feed",
        })
        // A worker that lost its job comes too late.
        await importRuns.record("new", 0, { outcome: "alreadySubscribed" })
        assert.equal((await importRuns.nextWaiting("new"))?.position, 2)
        assert.deepEqual(await importRuns.progress("new"), {
            total: 3,
            done: 2,
            subscribed: 1,
            alreadySubscribed: 0,
            failed: 1,
        })
        assert.equal((await importRuns.progress("hers")).done, 0)
    },
)

storageScenario(
    "a run finishes once, and trying again lets only its failed feeds wait",
    async ({ open, id }) => {
        const ada = id("ada")
        const { importRuns } = await open({ users: [testUser(ada)] })
        await importRuns.replace(run("run", ada))
        for (const [position, result] of [
            { outcome: "subscribed" as const },
            { outcome: "failed" as const, error: "internal" },
            { outcome: "alreadySubscribed" as const },
        ].entries())
            await importRuns.record("run", position, result)
        const round = { id: "run", userId: ada, round: 0 }
        assert.deepEqual(await importRuns.unfinished(), [round])
        const finishedAt = hoursAfter(PAST, 1)
        assert.equal(await importRuns.finish("run", finishedAt), true)
        assert.equal(await importRuns.finish("run", hoursAfter(PAST, 2)), false)
        assert.deepEqual((await importRuns.find(ada))?.finishedAt, finishedAt)
        assert.deepEqual(await importRuns.unfinished(), [])

        assert.equal((await importRuns.retryFailed(round)).round, 1)
        assert.deepEqual(await importRuns.unfinished(), [
            { ...round, round: 1 },
        ])
        assert.equal((await importRuns.nextWaiting("run"))?.position, 1)
        assert.equal((await importRuns.progress("run")).done, 2)
    },
)

storageScenario(
    "a feed whose Topic is deleted meanwhile goes to the root",
    async ({ open, id }) => {
        const [ada, topic] = [id("ada"), id("topic")]
        const tree = new TopicTree({
            userId: ada,
            topics: [{ id: topic, parentId: null, name: "Tech", position: 0 }],
            subscriptions: [],
        })
        const { importRuns, topics } = await open({
            users: [testUser(ada)],
            topicTrees: [tree],
        })
        await importRuns.replace(run("run", ada, topic))
        await topics.save(tree, tree.deleteTopic(topic))
        assert.equal((await importRuns.nextWaiting("run"))?.topicId, null)
    },
)
