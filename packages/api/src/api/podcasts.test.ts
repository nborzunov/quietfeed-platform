import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { refreshPostsAndSource } from "../application/sources/refreshSource.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { RssFeedFetcher } from "../infrastructure/rss/rssFeedFetcher.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { siteSources, type Answer } from "../test/support/siteReplay.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

/** RSS podcasts: Kind, audio and length, as the reader's app gets them. */

const rssLink = "https://show.example/feed"
const show = (names: string[], category = '<itunes:category text="Arts"/>') =>
    `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel><title>Show</title>${category}${names
        .map(
            (name) =>
                `<item><guid>${name}</guid><title>${name}</title><link>https://show.example/${name}</link>
                <enclosure url="http://audio.example/${name}.mp3" type="audio/mpeg" length="1"/>
                <itunes:duration>1:02:03</itunes:duration></item>`,
        )
        .join("")}</channel></rss>`

async function world(t: TestContext, feed: string) {
    const answers: Record<string, Answer> = { [rssLink]: feed }
    const site = siteSources((address) => answers[address.href])
    const reader = new RssFeedFetcher(site)
    const store = await testStorage({
        users: [testUser("u1")],
        sources: [
            new Source({ rssLink, kind: "posts", lastFetchAt: new Date(1) }),
        ],
        subscriptions: [
            new Subscription({ userId: "u1", rssLink, notify: true }),
        ],
    })
    const recorded: string[] = []
    const deps: FeedDeps = {
        ...featuresOff,
        ...store,
        now: () => new Date(),
        sourceLinks: reader,
        feeds: reader,
        newPosts: {
            ...featuresOff.newPosts,
            async record(created, subscribers) {
                recorded.push(...created.map(({ postId }) => postId))
                return featuresOff.newPosts.record(created, subscribers)
            },
        },
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
    let clock = Date.now()
    return {
        answers,
        store,
        recorded,
        refresh: () =>
            refreshPostsAndSource(
                rssLink,
                deps,
                "manual",
                new Date((clock += 24 * 60 * 60 * 1000)),
            ),
        get: async (path: string) =>
            (
                await app.inject({
                    url: `${path}${path.includes("?") ? "&" : "?"}userId=u1`,
                    headers: { cookie: "session=valid" },
                })
            ).json(),
    }
}

test("a followed podcast feed becomes a podcast at its next refresh, with its episodes and read states kept", async (t) => {
    const { store, recorded, refresh, get } = await world(t, show(["a", "b"]))
    // As the version before podcasts left it: Posts without audio.
    await refresh()
    await store.db.execute(
        "update posts set audio_url = null, length_seconds = null",
    )
    await store.db.execute("update sources set kind = 'posts'")
    await store.db.execute(
        "update sources set refresh_state = (refresh_state::jsonb #- '{lastAnswer}')::text",
    )
    const before = await store.db.query.userPosts.findMany()
    recorded.length = 0

    await refresh()
    assert.equal((await store.sources.findByLink(rssLink))?.kind, "podcast")
    assert.deepEqual(recorded, [])
    assert.deepEqual(await store.db.query.userPosts.findMany(), before)
    const { posts } = await get("/feed/posts?list=new&kind=podcast")
    assert.deepEqual(
        posts.map(({ postId }: { postId: string }) => postId).sort(),
        ["a", "b"],
    )
    const { post } = await get("/feed/post?postId=a")
    assert.equal(post.audioUrl, "https://audio.example/a.mp3")
    assert.equal((await store.posts.listByIds(["a"]))[0]?.lengthSeconds, 3723)
})

test("a podcast stays one after an odd answer", async (t) => {
    const { answers, store, refresh } = await world(t, show(["a"]))
    await refresh()
    answers[rssLink] = show(["a", "b"], "")
    await refresh()
    assert.equal((await store.sources.findByLink(rssLink))?.kind, "podcast")
})

test("an article read aloud opens without a player", async (t) => {
    const { refresh, get } = await world(t, show(["a"], ""))
    await refresh()
    const { post } = await get("/feed/post?postId=a")
    assert.equal(post.kind, "posts")
    assert.equal(post.audioUrl, undefined)
})
