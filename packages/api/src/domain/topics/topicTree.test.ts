import assert from "node:assert/strict"
import { test } from "node:test"
import {
    InvalidTopic,
    SubscriptionNotPlaced,
    TopicNotFound,
    TopicTree,
    type TopicNode,
} from "./topicTree.js"

const topic = (
    id: string,
    parentId: string | null,
    position = 0,
    name = id,
): TopicNode => ({ id, parentId, name, position })

/** Tech › Programming, News; a.xml in Programming, b.xml in Tech, c.xml at the root. */
function sample() {
    return new TopicTree({
        userId: "u1",
        topics: [
            topic("tech", null, 0, "Tech"),
            topic("news", null, 1, "News"),
            topic("code", "tech", 0, "Programming"),
        ],
        subscriptions: [
            { rssLink: "a.xml", topicId: "code", position: 0 },
            { rssLink: "b.xml", topicId: "tech", position: 0 },
            { rssLink: "c.xml", topicId: null, position: 0 },
        ],
    })
}

/** Ids of a level in its organized order. */
function level(tree: TopicTree, parentId: string | null) {
    return {
        topics: tree.topics
            .filter((t) => t.parentId === parentId)
            .toSorted((a, b) => a.position - b.position)
            .map((t) => t.id),
        subscriptions: tree.subscriptions
            .filter((s) => s.topicId === parentId)
            .toSorted((a, b) => a.position - b.position)
            .map((s) => s.rssLink),
    }
}

test("Topics nest to any depth and positions are numbered per level", () => {
    let tree = sample()
    for (let depth = 0; depth < 12; depth++)
        tree = tree.createTopic({
            id: `deep-${depth}`,
            name: `Level ${depth}`,
            parentId: depth === 0 ? "code" : `deep-${depth - 1}`,
        })
    assert.equal(tree.ancestorIds("deep-11").length, 14)
    assert.deepEqual(level(tree, null).topics, ["tech", "news"])
    assert.deepEqual(
        tree.topics.filter((t) => t.parentId === null).map((t) => t.position),
        [0, 1],
    )
})

test("a Topic needs a trimmed name of 1 to 200 characters", () => {
    const tree = sample()
    assert.equal(
        tree.createTopic({ id: "x", name: "  Music  " }).topic("x").name,
        "Music",
    )
    assert.throws(
        () => tree.createTopic({ id: "x", name: "   " }),
        InvalidTopic,
    )
    assert.throws(() => tree.renameTopic("tech", "x".repeat(201)), InvalidTopic)
    assert.equal(
        tree.renameTopic("tech", "Technology").topic("tech").name,
        "Technology",
    )
})

test("a new Topic goes at the end of its level, or at an index", () => {
    const tree = sample()
    assert.deepEqual(
        level(tree.createTopic({ id: "x", name: "X" }), null).topics,
        ["tech", "news", "x"],
    )
    assert.deepEqual(
        level(tree.createTopic({ id: "x", name: "X", index: 0 }), null).topics,
        ["x", "tech", "news"],
    )
    assert.throws(
        () => tree.createTopic({ id: "x", name: "X", parentId: "missing" }),
        TopicNotFound,
    )
    assert.throws(
        () => tree.createTopic({ id: "tech", name: "X" }),
        InvalidTopic,
    )
})

test("a Topic never moves inside itself or below itself", () => {
    const tree = sample()
    assert.throws(
        () => tree.moveTopic("tech", { parentId: "tech" }),
        InvalidTopic,
    )
    assert.throws(
        () => tree.moveTopic("tech", { parentId: "code" }),
        InvalidTopic,
    )
    const moved = tree.moveTopic("code", { parentId: "news" })
    assert.equal(moved.topic("code").parentId, "news")
    // Its Subscriptions travel with it.
    assert.deepEqual(moved.subscriptionsUnder("news"), ["a.xml"])
    assert.deepEqual(moved.subscriptionsUnder("tech"), ["b.xml"])
})

test("moving reorders a level", () => {
    const tree = sample().moveTopic("news", { parentId: null, index: 0 })
    assert.deepEqual(level(tree, null).topics, ["news", "tech"])
    const back = tree.moveTopic("news", { parentId: null, index: 99 })
    assert.deepEqual(level(back, null).topics, ["tech", "news"])
})

test("a Subscription is in at most one Topic and moves between Topics and the root", () => {
    const tree = sample()
    const moved = tree.moveSubscription("c.xml", { parentId: "code", index: 0 })
    assert.deepEqual(level(moved, "code").subscriptions, ["c.xml", "a.xml"])
    assert.equal(
        moved.subscriptions.filter((s) => s.rssLink === "c.xml").length,
        1,
    )
    const root = moved.moveSubscription("a.xml", { parentId: null })
    assert.deepEqual(level(root, null).subscriptions, ["a.xml"])
    assert.throws(() => tree.moveSubscription("gone.xml", { parentId: null }))
    assert.throws(
        () =>
            new TopicTree({
                userId: "u1",
                topics: [],
                subscriptions: [
                    { rssLink: "a.xml", topicId: null, position: 0 },
                    { rssLink: "a.xml", topicId: null, position: 1 },
                ],
            }),
        InvalidTopic,
    )
})

test("a Topic's list holds every Subscription under it", () => {
    const tree = sample()
    assert.deepEqual(tree.subscriptionsUnder("tech").toSorted(), [
        "a.xml",
        "b.xml",
    ])
    assert.deepEqual(tree.subscriptionsUnder("news"), [])
    assert.throws(() => tree.subscriptionsUnder("missing"), TopicNotFound)
})

test("deleting a Topic moves its contents up one level, in its place", () => {
    const tree = sample()
        .createTopic({ id: "web", name: "Web", parentId: "tech" })
        .moveSubscription("c.xml", { parentId: null })
    const after = tree.deleteTopic("tech")
    // Programming and Web take Tech's place before News.
    assert.deepEqual(level(after, null).topics, ["code", "web", "news"])
    // b.xml follows the root's own Subscriptions; nothing is unsubscribed.
    assert.deepEqual(level(after, null).subscriptions, ["c.xml", "b.xml"])
    assert.equal(after.subscriptions.length, tree.subscriptions.length)
    assert.deepEqual(after.subscriptionsUnder("code"), ["a.xml"])
    assert.deepEqual(
        tree.deletedIn(after).map((t) => t.id),
        ["tech"],
    )
})

test("deleting a nested Topic moves its contents to its parent", () => {
    const after = sample().deleteTopic("code")
    assert.deepEqual(level(after, "tech").subscriptions, ["b.xml", "a.xml"])
})

test("restructure creates, renames, moves and deletes in one step", () => {
    let next = 0
    const tree = sample()
    const after = tree.restructure(
        {
            topics: [
                { id: "draft-1", parentId: null, name: "Reading" },
                { id: "news", parentId: null, name: "World news" },
                { id: "code", parentId: "draft-1", name: "Programming" },
            ],
            subscriptions: [
                { rssLink: "b.xml", topicId: "draft-1" },
                { rssLink: "a.xml", topicId: "code" },
                { rssLink: "gone.xml", topicId: null },
            ],
            deletedTopicIds: ["tech"],
        },
        () => `generated-${++next}`,
    )
    assert.deepEqual(level(after, null).topics, ["generated-1", "news"])
    assert.equal(after.topic("news").name, "World news")
    assert.equal(after.topic("code").parentId, "generated-1")
    assert.deepEqual(
        tree.deletedIn(after).map((t) => t.id),
        ["tech"],
    )
    // c.xml wasn't listed (added elsewhere meanwhile): it keeps its place.
    assert.deepEqual(level(after, null).subscriptions, ["c.xml"])
    assert.ok(!after.subscriptions.some((s) => s.rssLink === "gone.xml"))
})

test("restructure keeps an unlisted Subscription under the nearest Topic that stays", () => {
    const after = sample().restructure(
        {
            topics: [{ id: "news", parentId: null, name: "News" }],
            subscriptions: [],
            deletedTopicIds: ["tech", "code"],
        },
        () => "unused",
    )
    assert.ok(after.subscriptions.every((s) => s.topicId === null))
    assert.equal(after.subscriptions.length, 3)
})

test("restructure deletes only the Topics it names; one the draft never saw stays", () => {
    // A draft made before Tech › Programming existed (another tab, or a failed load).
    const after = sample().restructure(
        {
            topics: [{ id: "news", parentId: null, name: "News" }],
            subscriptions: [{ rssLink: "c.xml", topicId: "news" }],
            deletedTopicIds: [],
        },
        () => "unused",
    )
    assert.deepEqual(level(after, null).topics, ["news", "tech"])
    assert.equal(after.topic("code").parentId, "tech")
    assert.equal(
        after.subscriptions.find((s) => s.rssLink === "a.xml")?.topicId,
        "code",
    )
    // Deleting a parent the draft names lifts an unseen child to the nearest Topic that stays.
    const lifted = sample().restructure(
        {
            topics: [{ id: "news", parentId: null, name: "News" }],
            subscriptions: [],
            deletedTopicIds: ["tech"],
        },
        () => "unused",
    )
    assert.equal(lifted.topic("code").parentId, null)
})

test("restructure refuses cycles and unknown parents", () => {
    const tree = sample()
    assert.throws(
        () =>
            tree.restructure(
                {
                    topics: [
                        { id: "tech", parentId: "code", name: "Tech" },
                        { id: "code", parentId: "tech", name: "Programming" },
                    ],
                    subscriptions: [],
                    deletedTopicIds: [],
                },
                () => "x",
            ),
        InvalidTopic,
    )
    assert.throws(
        () =>
            tree.restructure(
                {
                    topics: [{ id: "tech", parentId: "nowhere", name: "Tech" }],
                    subscriptions: [],
                    deletedTopicIds: [],
                },
                () => "x",
            ),
        TopicNotFound,
    )
})

test("the outline lists each level in its organized order, Topics first", () => {
    const tree = sample().moveSubscription("c.xml", { parentId: null })
    const outline = tree.outline()
    assert.deepEqual(
        outline.topics.map((entry) => entry.topic.name),
        ["Tech", "News"],
    )
    assert.deepEqual(outline.subscriptions, ["c.xml"])
    const tech = outline.topics[0]
    assert.deepEqual(
        tech.level.topics.map((entry) => entry.topic.name),
        ["Programming"],
    )
    assert.deepEqual(tech.level.subscriptions, ["b.xml"])
    assert.deepEqual(tech.level.topics[0].level, {
        topics: [],
        subscriptions: ["a.xml"],
    })
    assert.deepEqual(outline.topics[1].level, { topics: [], subscriptions: [] })
})
