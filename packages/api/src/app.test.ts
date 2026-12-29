import assert from "node:assert/strict"
import { createHmac, randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { FastifyInstance } from "fastify"
import sharp from "sharp"
import { generateVAPIDKeys } from "web-push"
import { buildApp } from "./app.js"
import type { OutgoingEmail } from "./application/delivery/deliveryDeps.js"
import { Digest } from "./domain/digests/digest.js"
import { Source } from "./domain/sources/source.js"
import {
    telegramChannelLink,
    youtubeFeedLink,
} from "./domain/sources/sourceLink.js"
import { Subscription } from "./domain/subscriptions/subscription.js"
import {
    configFrom,
    type Config,
} from "./infrastructure/config/configPlugin.js"
import { rebuildIndexCommand } from "./infrastructure/search/rebuildIndexCommand.js"
import {
    startTestPostIndex,
    type TestPostIndex,
} from "./test/support/elasticsearchContainer.js"
import {
    dockerAvailable,
    startRedisContainer,
    type RedisContainer,
} from "./test/support/redisContainer.js"
import { createScratchDatabase } from "./test/support/scratchDatabase.js"
import { StreamClient } from "./test/support/sseClient.js"
import { testBrowser } from "./test/support/testPushDevice.js"

/*
 * Starts the app readers get (`buildApp`) on a real PostgreSQL, Redis and
 * Elasticsearch; only the providers, the image hosts and the mailer are stand-ins. Each test
 * checks that a feature is connected, through what a reader sees; the rules
 * of each feature have tests of their own. Needs Docker and TEST_DATABASE_URL.
 */

const skip = !process.env.TEST_DATABASE_URL
    ? "TEST_DATABASE_URL is not set"
    : !dockerAvailable()
      ? "Docker is not available"
      : false

const ARCHIVE = "https://archive.example"
const METRICS_TOKEN = "composed-app-metrics-token-32-chars"

type Item = { id: string; publishedAt: Date }

/** A WordPress blog: its feed lists `latest`, and `?paged=2` lists `older`. */
type Blog = { latest: Item[]; older: Item[] }

function hoursAgo(hours: number): Date {
    return new Date(Date.now() - hours * 3_600_000)
}

function feedXml(host: string, items: Item[]): string {
    const entries = items.map(
        ({ id, publishedAt }) =>
            `<item><guid>${host}-${id}</guid><title>${id}</title>
            <link>https://${host}/${id}</link>
            <pubDate>${publishedAt.toUTCString()}</pubDate></item>`,
    )
    return `<rss version="2.0"><channel><title>${host}</title>
        <link>https://${host}</link>
        <image><url>https://${host}/picture.png</url></image>
        <generator>https://wordpress.org/?v=6.9</generator>
        ${entries.join("")}</channel></rss>`
}

function channelXml(id: string): string {
    return `<feed xmlns="http://www.w3.org/2005/Atom"><title>Channel</title>
        <entry><id>yt:video:video${id.slice(-6)}</id><title>A video</title>
        <link rel="alternate" href="https://www.youtube.com/watch?v=video${id.slice(-6)}"/>
        <published>${hoursAgo(1).toISOString()}</published></entry>
        <author><name>${id}</name></author></feed>`
}

async function eventually<T>(
    check: () => T | Promise<T>,
    timeoutMs = 10_000,
): Promise<T> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            return await check()
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(100)
        }
    }
}

describe("the composed app", { skip, timeout: 240_000 }, () => {
    const blogs = new Map<string, Blog>()
    const codes = new Map<string, string>()
    const emails: OutgoingEmail[] = []
    /** What the push service received, by its path. */
    const pushes = new Map<string, Uint8Array>()
    /** What YouTube's hub was asked for. */
    const hubRequests: URLSearchParams[] = []
    const vapid = generateVAPIDKeys()
    let redis: RedisContainer | undefined
    let elastic: TestPostIndex | undefined
    let config: Config
    let database: Awaited<ReturnType<typeof createScratchDatabase>> | undefined
    let app: FastifyInstance
    let created: FastifyInstance | undefined
    let picture: Buffer

    const providers: typeof fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input)
        // Every video of the channel is a Short.
        if (url.pathname.startsWith("/shorts/")) return new Response("")
        if (url.pathname === "/youtube/v3/videos")
            return Response.json({
                items: url.searchParams
                    .get("id")!
                    .split(",")
                    .map((id) => ({
                        id,
                        contentDetails: { duration: "PT45S" },
                    })),
            })
        if (url.host === "pubsubhubbub.appspot.com") {
            hubRequests.push(new URLSearchParams(String(init!.body)))
            return new Response(null, { status: 202 })
        }
        if (url.pathname === "/feeds/videos.xml")
            return new Response(channelXml(url.searchParams.get("channel_id")!))
        if (url.host === "push.example") {
            pushes.set(url.pathname, init!.body as Uint8Array)
            return new Response(null, { status: 201 })
        }
        const blog = blogs.get(url.host)
        if (blog && url.pathname === "/latest")
            return new Response(
                `<html><head><title>latest</title></head><body><article><p>${"The latest story, told whole. ".repeat(40)}</p></article></body></html>`,
                { headers: { "content-type": "text/html" } },
            )
        if (!blog || url.pathname !== "/feed")
            return new Response("", { status: 404 })
        const page = url.searchParams.get("paged")
        if (page === null) return new Response(feedXml(url.host, blog.latest))
        if (page === "2") return new Response(feedXml(url.host, blog.older))
        return new Response("", { status: 404 })
    }

    before(async () => {
        picture = await sharp({
            create: {
                width: 600,
                height: 400,
                channels: 3,
                background: "#336699",
            },
        })
            .png()
            .toBuffer()
        database = await createScratchDatabase()
        redis = await startRedisContainer()
        elastic = await startTestPostIndex()
        config = configFrom({
            DATABASE_URL: database.url,
            REDIS_URL: redis.url,
            ELASTICSEARCH_URL: elastic.url,
            SEARCH_ENABLED: "true",
            SESSION_SECRET: "composed-app-test-secret-at-least-32-chars",
            LOG_LEVEL: "fatal",
            METRICS_TOKEN,
            API_PUBLIC_URL: "https://app.example/api",
            PLATFORMS_OFF: "vimeo",
            YOUTUBE_API_KEY: "test-key",
            IMAGE_BUCKET: "images",
            IMAGE_PUBLIC_BASE_URL: ARCHIVE,
            OLDER_POSTS_PAGES_PER_SECOND: "50",
            VAPID_PUBLIC_KEY: vapid.publicKey,
            VAPID_PRIVATE_KEY: vapid.privateKey,
            VAPID_SUBJECT: "mailto:push@example.com",
            // Without a DNS lookup: the blogs only exist here.
            DEV_TRUSTED_FEED_HOSTS:
                "older.example,state.example,push-news.example,images.example,email.example,digest.example,live.example,search.example,waiting.example,import.example,muting.example,article.example,www.youtube.com",
        })
        app = await buildApp(config, {
            tracking: undefined,
            onCreate: (app) => (created = app),
            outside: {
                fetch: providers,
                images: {
                    fetcher: {
                        fetch: async () => ({
                            bytes: picture,
                            contentType: "image/png",
                        }),
                    },
                    bucket: { async put() {} },
                    async close() {},
                },
                mailer: {
                    async sendSignInCode(email, code) {
                        codes.set(email, code)
                    },
                    async sendAccountDeleted() {},
                    async sendEmail(email) {
                        emails.push(email)
                    },
                },
            },
        })
        await app.listen({ port: 0, host: "127.0.0.1" })
    })

    after(async () => {
        await created?.close()
        redis?.remove()
        await elastic?.close()
        await database?.drop()
    })

    /** A signed-in reader and a blog of their own. */
    async function reader(host: string) {
        const blog: Blog = {
            latest: [{ id: "latest", publishedAt: hoursAgo(1) }],
            older: [{ id: "older", publishedAt: hoursAgo(1000) }],
        }
        blogs.set(host, blog)
        // Sign-in is limited per address, so each reader has their own.
        const remoteAddress = `10.0.0.${blogs.size}`
        const rssLink = `https://${host}/feed`
        const email = `${randomUUID()}@example.com`
        let cookie = ""
        const call = async (
            method: "GET" | "POST" | "PUT" | "PATCH",
            url: string,
            payload?: object,
        ) => {
            const response = await app.inject({
                method,
                url,
                remoteAddress,
                headers: { cookie },
                ...(payload ? { payload } : {}),
            })
            assert.equal(response.statusCode, 200, `${url}: ${response.body}`)
            return response
        }
        await call("POST", "/auth/sign-in/request", { email })
        const verified = await call("POST", "/auth/sign-in/verify", {
            email,
            code: codes.get(email),
        })
        const session = verified.cookies.find(({ name }) => name === "session")
        cookie = `session=${session?.value}`
        const { id: userId } = verified.json() as { id: string }

        const source = { userId, rawRssLink: rssLink }
        const subscription = async () => {
            const { feeds } = (
                await call("GET", `/feed?userId=${userId}`)
            ).json() as {
                feeds: {
                    rssLink: string
                    imageUrl?: string
                    olderPosts?: string
                }[]
            }
            return feeds.find((feed) => feed.rssLink === rssLink)
        }
        return {
            blog,
            cookie,
            email,
            rssLink,
            userId,
            call,
            subscription,
            preview: () => call("POST", "/feed/preview", source),
            subscribe: () => call("POST", "/feed", source),
            async posts() {
                const query = new URLSearchParams({
                    userId,
                    list: "subscription",
                    rssLink,
                })
                const list = await call("GET", `/feed/posts?${query}`)
                return (
                    list.json() as {
                        posts: { postId: string; imageUrl?: string }[]
                    }
                ).posts
            },
            /** A refresh finds a Post published now. */
            async publish(id: string) {
                blog.latest.unshift({ id, publishedAt: new Date() })
                // The preview started the five-minute refresh cooldown.
                await app.pg.query(
                    "update sources set refresh_state = null where rss_link = $1",
                    [rssLink],
                )
                await call("POST", "/feed/refresh", source)
            },
            /** Subscribes and waits until the blog's picture is archived. */
            async subscribeWithArchivedPicture() {
                await this.preview()
                await this.subscribe()
                await eventually(async () =>
                    assert.ok(
                        (await subscription())?.imageUrl?.startsWith(ARCHIVE),
                        "the picture is not archived",
                    ),
                )
            },
        }
    }

    test("the first Subscription to a Source loads its older Posts", async () => {
        const ada = await reader("older.example")
        await ada.preview()
        await ada.subscribe()
        await eventually(async () =>
            assert.deepEqual(
                (await ada.posts()).map((post) => post.postId),
                ["older.example-latest", "older.example-older"],
            ),
        )
    })

    test("the operator's metrics count refreshes", async () => {
        const ada = await reader("state.example")
        await ada.preview()
        const { body } = await app.inject({
            url: "/metrics",
            headers: { authorization: `Bearer ${METRICS_TOKEN}` },
        })
        assert.match(
            body,
            /source_refreshes\{platform="rss",result="worked"\} [1-9]/,
        )
    })

    test("a platform switched off by its setting takes no new Sources", async () => {
        const ada = await reader("state.example")
        const response = await app.inject({
            method: "POST",
            url: "/feed/preview",
            headers: { cookie: ada.cookie },
            payload: {
                userId: ada.userId,
                rawRssLink: "https://vimeo.com/someone",
            },
        })
        assert.equal(response.statusCode, 422)
        assert.deepEqual(response.json(), { error: "platform-off" })
    })

    test("an unknown platform in the setting stops the start", async () => {
        await assert.rejects(
            buildApp(
                { ...config, PLATFORMS_OFF: "vimeo, telegrm" },
                {
                    tracking: undefined,
                    onCreate: () => assert.fail("nothing starts"),
                },
            ),
            /PLATFORMS_OFF: Unknown platform: telegrm\. Known platforms: youtube, /,
        )
    })

    test("a platform whose Sources fail is noted for the operator", async () => {
        for (const name of ["one", "two", "three"])
            await app.repositories.sources.save(
                new Source({
                    rssLink: telegramChannelLink(`${name}_channel`),
                    lastFetchAt: hoursAgo(24),
                    refreshState: {
                        attemptAt: hoursAgo(1).getTime(),
                        error: "Provider unavailable (403)",
                    },
                }),
            )
        await app.jobs.enqueue("platforms.watch", {})
        await eventually(async () => {
            const { rows } = await app.pg.query(
                "select platform from platform_alerts",
            )
            assert.deepEqual(rows, [{ platform: "telegram" }])
        })
    })

    test("a followed YouTube channel is registered for Notices, and one brings its check forward", async () => {
        const channel = `UC${"n".repeat(22)}`
        const rssLink = youtubeFeedLink(channel)
        const ada = await reader("state.example")
        await app.repositories.sources.save(
            new Source({
                rssLink,
                lastFetchAt: hoursAgo(1),
                refreshState: {
                    attemptAt: hoursAgo(1).getTime(),
                    dueAt: Date.now() + 3_600_000,
                },
            }),
        )
        await app.repositories.subscriptions.create(
            new Subscription({ userId: ada.userId, rssLink }),
        )
        await app.jobs.enqueue("notices.ask", {})
        const request = await eventually(() => {
            const found = hubRequests.find((asked) =>
                asked.get("hub.topic")?.endsWith(channel),
            )
            assert.ok(found, "the hub was not asked")
            return found
        })
        const url = request
            .get("hub.callback")!
            .replace("https://app.example/api", "")
        const answer = await app.inject({
            url,
            query: {
                "hub.mode": "subscribe",
                "hub.topic": request.get("hub.topic")!,
                "hub.challenge": "challenge",
                "hub.lease_seconds": "864000",
            },
        })
        assert.equal(answer.body, "challenge")
        const body = "<feed/>"
        const signature = createHmac("sha1", request.get("hub.secret")!)
            .update(body)
            .digest("hex")
        const notice = await app.inject({
            method: "POST",
            url,
            headers: {
                "content-type": "application/atom+xml",
                "x-hub-signature": `sha1=${signature}`,
            },
            body,
        })
        assert.equal(notice.statusCode, 204)
        await app.jobs.enqueue("crawl.run", {})
        await eventually(async () => {
            const posts = await app.repositories.posts.listNewest(rssLink, 5)
            assert.equal(posts.length, 1)
        })
    })

    test("GET /feed says how loading a Source's older Posts stands", async () => {
        const ada = await reader("state.example")
        await ada.preview()
        await ada.subscribe()
        await eventually(async () =>
            assert.equal((await ada.subscription())?.olderPosts, "complete"),
        )
    })

    test("images of a new Source are archived, and the feed answers with the archived ones", async () => {
        const ada = await reader("images.example")
        await ada.subscribeWithArchivedPicture()
        const [post] = await ada.posts()
        assert.ok(post?.imageUrl?.startsWith(ARCHIVE), String(post?.imageUrl))
    })

    test("a new Post is emailed to a reader with Notify on, with its archived image", async () => {
        const ada = await reader("email.example")
        await ada.subscribeWithArchivedPicture()
        await ada.call("PUT", "/settings/channels", { email: true })
        await ada.call("PATCH", "/settings/subscriptions/notify", {
            rssLink: ada.rssLink,
            notify: true,
            email: true,
        })
        await ada.publish("new")
        const email = await eventually(() => {
            const sent = emails.find(({ to }) => to === ada.email)
            assert.ok(sent, "no email was sent")
            return sent
        })
        assert.equal(email.subject, "email.example: new")
        assert.match(email.html, new RegExp(`src="${ARCHIVE}/`))
        assert.doesNotMatch(email.html, /picture\.png/)
    })

    test("a new Post is pushed to a registered browser until the reader signs out there", async () => {
        const ada = await reader("push-news.example")
        await ada.preview()
        await ada.subscribe()
        const { settings } = (
            await ada.call("PUT", "/settings/channels", { push: true })
        ).json()
        assert.equal(settings.channels.push, true)
        await ada.call("PATCH", "/settings/subscriptions/notify", {
            rssLink: ada.rssLink,
            notify: true,
        })
        const listed = async () =>
            (await ada.call("GET", "/push/devices")).json() as {
                publicKey: string
                devices: unknown[]
            }
        assert.equal((await listed()).publicKey, vapid.publicKey)
        const browser = testBrowser()
        const pushEndpoint = `https://push.example/${ada.userId}`
        await ada.call("PUT", "/push/devices", {
            endpoint: pushEndpoint,
            keys: browser.keys,
        })
        await ada.publish("pushed")
        const body = await eventually(() => {
            const received = pushes.get(`/${ada.userId}`)
            assert.ok(received, "nothing was pushed")
            return received
        })
        assert.partialDeepStrictEqual(browser.read(body), {
            title: "push-news.example",
            body: "pushed",
        })
        assert.equal((await listed()).devices.length, 1)
        await ada.call("POST", "/auth/sign-out", { pushEndpoint })
        const { rows } = await app.pg.query(
            "select id from push_devices where user_id = $1",
            [ada.userId],
        )
        assert.deepEqual(rows, [])
    })

    test("opening a Post of a feed with summaries loads its full article", async () => {
        const ada = await reader("article.example")
        await ada.preview()
        await ada.subscribe()
        const [post] = await ada.posts()
        const input = { userId: ada.userId, postId: post!.postId }
        await eventually(async () => {
            const asked = await ada.call("POST", "/feed/post/article", input)
            assert.equal(asked.json().article, "ready")
        })
        const opened = await ada.call(
            "GET",
            `/feed/post?${new URLSearchParams(input)}`,
        )
        assert.match(opened.json().post.content, /told whole/)
    })

    test("a Digest shows archived images", async () => {
        const ada = await reader("digest.example")
        await ada.subscribeWithArchivedPicture()
        const id = randomUUID()
        await app.repositories.digests.create(
            new Digest({
                id,
                userId: ada.userId,
                frequency: "daily",
                periodStart: hoursAgo(24),
                periodEnd: new Date(),
                createdAt: new Date(),
                posts: [
                    { postId: "digest.example-latest", rssLink: ada.rssLink },
                ],
            }),
        )
        const { groups } = (await ada.call("GET", `/digests/${id}`)).json() as {
            groups: {
                source: { imageUrl?: string }
                posts: { imageUrl?: string }[]
            }[]
        }
        const shown = [
            groups[0]?.source.imageUrl,
            groups[0]?.posts[0]?.imageUrl,
        ]
        for (const url of shown)
            assert.ok(url?.startsWith(ARCHIVE), String(url))
    })

    test("an open event stream follows a Source as soon as the reader subscribes", async (t) => {
        const ada = await reader("live.example")
        await ada.preview()
        const { port } = app.addresses()[0]!
        const stream = await StreamClient.open(`http://127.0.0.1:${port}`, {
            cookie: ada.cookie,
        })
        t.after(() => stream.close())
        assert.equal(stream.status, 200)
        await ada.subscribe()
        // Without the hook the hub would notice only once its list of the
        // reader's Subscriptions is 30 seconds old.
        await eventually(async () => {
            await app.events.publish("source.refreshState", {
                rssLink: ada.rssLink,
                status: "refreshing",
                refresh: {},
            })
            await sleep(100)
            assert.ok(stream.events("source.refreshState").length > 0)
        })
    })

    test("global search finds a new Post, and its setting is saved", async () => {
        await rebuildIndexCommand(config, () => {})
        const ada = await reader("search.example")
        await ada.preview()
        await ada.subscribe()
        // The sync job adds the Posts within seconds.
        await eventually(async () => {
            const found = (
                await ada.call("POST", "/search/posts", { q: "latest" })
            ).json() as { results: { post: { postId: string } }[] }
            assert.deepEqual(
                found.results.map(({ post }) => post.postId),
                ["search.example-latest"],
            )
        }, 30_000)

        await ada.call("PUT", "/settings/search", { text: false })
        const me = (await ada.call("GET", "/auth/me")).json() as object
        assert.partialDeepStrictEqual(me, {
            searchEnabled: true,
            searchText: false,
        })
    })

    test("a confirmed import subscribes in the background and tells the open event stream", async (t) => {
        const ada = await reader("import.example")
        const { port } = app.addresses()[0]!
        const stream = await StreamClient.open(`http://127.0.0.1:${port}`, {
            cookie: ada.cookie,
        })
        t.after(() => stream.close())
        await ada.call("POST", "/import", {
            file: `<opml version="2.0"><body><outline text="Blog" xmlUrl="${ada.rssLink}"/></body></opml>`,
        })
        await eventually(async () => {
            const { run } = (await ada.call("GET", "/import")).json() as {
                run: { finishedAt?: string; subscribed: number }
            }
            assert.ok(run.finishedAt)
            assert.equal(run.subscribed, 1)
        })
        assert.ok(await ada.subscription())
        await eventually(() =>
            assert.ok(stream.events("import.progress").length > 0),
        )
    })

    test("new Posts arrive muted by a Mute rule, and as Shorts YouTube is asked about, with their length", async () => {
        const ada = await reader("muting.example")
        await ada.preview()
        await ada.subscribe()
        await ada.call("POST", "/mute-rules", {
            phrase: "giveaway",
            field: "title",
            scope: { kind: "all" },
            duration: "forever",
        })
        ada.blog.latest.unshift({ id: "giveaway", publishedAt: new Date() })
        await app.pg.query(
            "update sources set refresh_state = null where rss_link = $1",
            [ada.rssLink],
        )
        await ada.call("POST", "/feed/refresh", {
            userId: ada.userId,
            rawRssLink: ada.rssLink,
        })
        const { rules } = (await ada.call("GET", "/mute-rules")).json() as {
            rules: { mutedCount: number }[]
        }
        assert.equal(rules[0]?.mutedCount, 1)

        const source = {
            userId: ada.userId,
            rawRssLink:
                "https://www.youtube.com/feeds/videos.xml?channel_id=UCaaaaaaaaaaaaaaaaaaaaaa",
        }
        await ada.call("POST", "/feed/preview", source)
        const { rssLink } = (
            await ada.call("POST", "/feed", source)
        ).json() as {
            rssLink: string
        }
        await ada.call("POST", "/mute-rules/hide-shorts", {
            rssLink,
            hide: true,
        })
        // The next refresh reads the feed as if the video were new.
        await app.pg.query("delete from posts where rss_link = $1", [rssLink])
        await app.pg.query(
            "update sources set refresh_state = null where rss_link = $1",
            [rssLink],
        )
        await ada.call("POST", "/feed/refresh", source)
        const query = new URLSearchParams({
            userId: ada.userId,
            list: "subscription",
            rssLink,
            muted: "1",
        })
        const { posts } = (
            await ada.call("GET", `/feed/posts?${query}`)
        ).json() as { posts: { muted?: object; lengthSeconds?: number }[] }
        assert.deepEqual(
            posts.map(({ muted, lengthSeconds }) => [muted, lengthSeconds]),
            [[{ reason: "short" }, 45]],
        )
    })

    test("opening the app makes a Source that was not checked for hours due", async () => {
        const ada = await reader("waiting.example")
        await ada.preview()
        await ada.subscribe()
        const later = new Date(Date.now() + 6 * 3_600_000)
        await app.pg.query(
            `update sources set due_at = $2, refresh_state =
                (refresh_state::jsonb || jsonb_build_object(
                    'attemptAt', $3::bigint, 'dueAt', $4::bigint))::text
             where rss_link = $1`,
            [ada.rssLink, later, hoursAgo(3).getTime(), later.getTime()],
        )
        await ada.call("GET", "/auth/me")
        await eventually(async () => {
            const { rows } = await app.pg.query<{ due_at: Date }>(
                "select due_at from sources where rss_link = $1",
                [ada.rssLink],
            )
            assert.ok(rows[0]!.due_at < later)
        })
    })
})
