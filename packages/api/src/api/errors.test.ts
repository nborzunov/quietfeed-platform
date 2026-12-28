import assert from "node:assert/strict"
import {
    InvalidMuteRule,
    MissingMuteRule,
    TooManyMuteRules,
} from "../domain/muting/muteRule.js"
import { ShortsNotSupported } from "../domain/sources/youtubeVideo.js"
import { ImportRunning, MissingImportRun } from "../domain/imports/importRun.js"
import { PersonalFeed } from "../domain/sources/personalFeed.js"
import { PodcastWithoutFeed, UnknownPodcast } from "../domain/sources/source.js"
import {
    InvalidImportFile,
    NoImportedFeeds,
    ImportFileTooLarge,
    TooManyImportedFeeds,
} from "../domain/imports/importedSubscriptions.js"
import { Writable } from "node:stream"
import { test } from "node:test"
import rateLimit from "@fastify/rate-limit"
import {
    serializerCompiler,
    validatorCompiler,
    type FastifyPluginAsyncZod,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import { z } from "zod"
import { InvalidRssLink } from "../application/sources/refreshSource.js"
import { ErasureNotConfirmed } from "../domain/accounts/account.js"
import { MissingDigest } from "../domain/digests/digest.js"
import { MissingNotification } from "../domain/notifications/notification.js"
import { InvalidNotificationSettings } from "../domain/notifications/notificationSettings.js"
import { InvalidUnsubscribeToken } from "../domain/notifications/unsubscribeToken.js"
import { InvalidPageCursor } from "../domain/pagination.js"
import {
    CannotMarkListRead,
    InvalidPostList,
} from "../domain/posts/postList.js"
import { InvalidPost } from "../domain/posts/post.js"
import { InvalidPushDevice } from "../domain/push/pushDevice.js"
import { PlatformOff } from "../domain/sources/platformsOff.js"
import {
    RefreshesBusy,
    SourceUnavailable,
} from "../domain/sources/refreshPolicy.js"
import {
    InvalidRawRssLink,
    InvalidSource,
    InvalidProfileLink,
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    InvalidYouTubePlaylist,
    NoFeedFound,
    MissingSource,
    PrivateProfile,
    SourceNotLoaded,
    UnreadableProfile,
    UnreadableSpotifyShow,
    UnreadableYouTubeChannel,
} from "../domain/sources/source.js"
import {
    AlreadySubscribed,
    InvalidSubscription,
    NotSubscribed,
} from "../domain/subscriptions/subscription.js"
import {
    InvalidUserPost,
    MissingUserPost,
} from "../domain/userPosts/userPost.js"
import {
    InvalidTopic,
    StaleTopicStructure,
    SubscriptionNotPlaced,
    TopicNotFound,
} from "../domain/topics/topicTree.js"
import { InvalidEmail, MissingUser } from "../domain/users/user.js"
import { RATE_LIMIT_UNAVAILABLE } from "../infrastructure/redis/rateLimitStore.js"
import { readdirSync, readFileSync } from "node:fs"
import { ERROR_CODES } from "./errorCodes.js"
import { domainFailures, registerErrorHandling } from "./errors.js"

type LogLine = { level: number; msg: string; reqId?: string; err?: unknown }

/** An app whose `/boom` route throws `error`, with its log lines collected. */
async function appThrowing(error: unknown, extra?: FastifyPluginAsyncZod) {
    const lines: LogLine[] = []
    const stream = new Writable({
        write(chunk, _encoding, done) {
            lines.push(JSON.parse(String(chunk)) as LogLine)
            done()
        },
    })
    const app = Fastify({ logger: { level: "info", stream } })
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    registerErrorHandling(app)
    app.get("/boom", async () => {
        throw error
    })
    if (extra) await app.register(extra)
    await app.ready()
    return { app, lines }
}

const userTriggerable: Array<[string, Error, number, string]> = [
    ["InvalidRawRssLink", new InvalidRawRssLink(), 400, "invalid-link"],
    [
        "InvalidYouTubeChannel",
        new InvalidYouTubeChannel(),
        400,
        "invalid-youtube-link",
    ],
    [
        "InvalidYouTubePlaylist",
        new InvalidYouTubePlaylist(),
        400,
        "invalid-youtube-playlist",
    ],
    [
        "InvalidSpotifyShow",
        new InvalidSpotifyShow(),
        400,
        "invalid-spotify-link",
    ],
    ["InvalidRssLink", new InvalidRssLink(), 422, "not-a-feed"],
    ["NoFeedFound", new NoFeedFound(), 422, "no-feed-found"],
    [
        "UnreadableYouTubeChannel",
        new UnreadableYouTubeChannel(),
        422,
        "youtube-unreadable",
    ],
    [
        "UnreadableSpotifyShow",
        new UnreadableSpotifyShow(),
        422,
        "spotify-unreadable",
    ],
    [
        "InvalidProfileLink",
        new InvalidProfileLink(),
        400,
        "invalid-profile-link",
    ],
    ["UnreadableProfile", new UnreadableProfile(), 422, "profile-unreadable"],
    ["PlatformOff", new PlatformOff("telegram"), 422, "platform-off"],
    ["PrivateProfile", new PrivateProfile(), 422, "profile-private"],
    [
        "SourceUnavailable",
        new SourceUnavailable("Provider unavailable (503)"),
        422,
        "source-unavailable",
    ],
    [
        "SourceUnavailable (removed)",
        new SourceUnavailable("Source was not found (404)", undefined, true),
        422,
        "source-removed",
    ],
    [
        "SourceNotLoaded",
        new SourceNotLoaded("https://a.test/feed"),
        409,
        "preview-required",
    ],
    ["AlreadySubscribed", new AlreadySubscribed(), 409, "already-subscribed"],
    ["NotSubscribed", new NotSubscribed(), 400, "not-subscribed"],
    ["MissingUserPost", new MissingUserPost("u", "p"), 404, "post-not-found"],
    [
        "MissingNotification",
        new MissingNotification("u", "n"),
        404,
        "notification-not-found",
    ],
    ["MissingDigest", new MissingDigest("u", "d"), 404, "digest-not-found"],
    ["InvalidPageCursor", new InvalidPageCursor(), 400, "invalid-cursor"],
    ["InvalidPostList", new InvalidPostList("order"), 400, "invalid-request"],
    ["CannotMarkListRead", new CannotMarkListRead(), 400, "invalid-request"],
    ["TopicNotFound", new TopicNotFound("t"), 404, "topic-not-found"],
    ["PersonalFeed", new PersonalFeed(), 422, "personal-feed"],
    ["UnknownPodcast", new UnknownPodcast(), 422, "podcast-not-found"],
    [
        "PodcastWithoutFeed",
        new PodcastWithoutFeed(),
        422,
        "podcast-without-feed",
    ],
    ["InvalidImportFile", new InvalidImportFile(), 400, "invalid-import-file"],
    ["ImportFileTooLarge", new ImportFileTooLarge(), 413, "import-too-large"],
    [
        "TooManyImportedFeeds",
        new TooManyImportedFeeds(),
        400,
        "import-too-many-feeds",
    ],
    ["NoImportedFeeds", new NoImportedFeeds(), 400, "import-empty"],
    ["MissingMuteRule", new MissingMuteRule(), 404, "mute-rule-not-found"],
    ["InvalidMuteRule", new InvalidMuteRule("x"), 400, "invalid-mute-rule"],
    ["TooManyMuteRules", new TooManyMuteRules(), 409, "too-many-mute-rules"],
    [
        "ShortsNotSupported",
        new ShortsNotSupported(),
        400,
        "shorts-not-supported",
    ],
    ["ImportRunning", new ImportRunning(), 409, "import-running"],
    ["MissingImportRun", new MissingImportRun(), 404, "not-found"],
    ["InvalidTopic", new InvalidTopic("cycle"), 400, "invalid-topic"],
    [
        "StaleTopicStructure",
        new StaleTopicStructure(),
        409,
        "stale-topic-structure",
    ],
    [
        "SubscriptionNotPlaced",
        new SubscriptionNotPlaced("https://a.test/feed"),
        400,
        "not-subscribed",
    ],
    [
        "InvalidUserPost",
        new InvalidUserPost("A playback position is in whole seconds"),
        400,
        "invalid-request",
    ],
    [
        "InvalidNotificationSettings",
        new InvalidNotificationSettings("Time zone is invalid"),
        400,
        "invalid-settings",
    ],
    [
        "InvalidPushDevice",
        new InvalidPushDevice("Push key is invalid"),
        400,
        "invalid-push-device",
    ],
    ["ErasureNotConfirmed", new ErasureNotConfirmed(), 400, "not-confirmed"],
    [
        "InvalidUnsubscribeToken",
        new InvalidUnsubscribeToken(),
        400,
        "invalid-token",
    ],
    ["InvalidEmail", new InvalidEmail(), 400, "invalid-email"],
    [
        "InvalidSubscription",
        new InvalidSubscription("User id is required"),
        400,
        "invalid-request",
    ],
    ["MissingUser", new MissingUser("u"), 401, "signed-out"],
]

for (const [name, error, status, code] of userTriggerable) {
    test(`${name} answers ${status} ${code}`, async (t) => {
        const { app, lines } = await appThrowing(error)
        t.after(() => app.close())
        const response = await app.inject({ method: "GET", url: "/boom" })
        assert.equal(response.statusCode, status)
        const body = response.json()
        assert.deepEqual(Object.keys(body), ["error"])
        assert.equal(body.error, code)
        // A reader's mistake is not a server fault.
        assert.equal(
            lines.some((line) => line.level >= 50),
            false,
        )
    })
}

test("every listed domain error has a test row", () => {
    const tested = new Set(
        userTriggerable.map(([, error]) => error.constructor),
    )
    for (const [type] of domainFailures)
        assert.ok(tested.has(type), `${type.name} has no mapping test`)
})

for (const [name, error] of [
    ["an unexpected Error", new Error('relation "users" does not exist')],
    ["MissingSource (a data fault)", new MissingSource("https://a.test", "u")],
    ["an invariant violation", new InvalidSource("Kind is invalid")],
    ["InvalidPost", new InvalidPost("Post id is required")],
    ["a thrown string", "secret detail"],
] as const) {
    test(`${name} answers 500 internal without details and logs the request id`, async (t) => {
        const { app, lines } = await appThrowing(error)
        t.after(() => app.close())
        const response = await app.inject({ method: "GET", url: "/boom" })
        assert.equal(response.statusCode, 500)
        assert.deepEqual(response.json(), {
            error: "internal",
        })
        assert.doesNotMatch(response.body, /relation|stack|secret|Kind|\.ts/)
        const requestId = response.headers["x-request-id"]
        assert.ok(requestId)
        const logged = lines.find((line) => line.msg === "request failed")
        assert.ok(logged)
        assert.equal(logged.level, 50)
        assert.equal(logged.reqId, requestId)
    })
}

for (const [name, error] of [
    [
        "a refused PostgreSQL connection",
        Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), {
            code: "ECONNREFUSED",
        }),
    ],
    [
        "a wrapped PostgreSQL shutdown",
        new Error("Failed query: select 1", {
            cause: Object.assign(new Error("terminating connection"), {
                code: "57P01",
            }),
        }),
    ],
    ["a pool timeout", new Error("timeout exceeded when trying to connect")],
    ["a refresh whose turn did not come", new RefreshesBusy()],
    [
        "Redis refusing a command",
        new Error(
            "Stream isn't writeable and enableOfflineQueue options is false",
        ),
    ],
] as const) {
    test(`${name} answers 503 unavailable with retry-after`, async (t) => {
        const { app, lines } = await appThrowing(error)
        t.after(() => app.close())
        const response = await app.inject({ method: "GET", url: "/boom" })
        assert.equal(response.statusCode, 503)
        assert.equal(response.json().error, "unavailable")
        assert.doesNotMatch(response.body, /ECONNREFUSED|10\.0\.0\.5|Stream/)
        assert.equal(response.headers["retry-after"], "30")
        assert.ok(lines.some((line) => line.level === 50))
    })
}

test("a rate limit that cannot be checked answers 503 unavailable", async (t) => {
    const error = Object.assign(new Error("The rate limit cannot be checked"), {
        statusCode: 503,
        code: RATE_LIMIT_UNAVAILABLE,
    })
    const { app } = await appThrowing(error)
    t.after(() => app.close())
    const response = await app.inject({ method: "GET", url: "/boom" })
    assert.equal(response.statusCode, 503)
    assert.equal(response.json().error, "unavailable")
})

test("schema validation failures answer 400 invalid-request without validator details", async (t) => {
    const { app } = await appThrowing(new Error("unused"), async (routes) => {
        routes.post(
            "/strict",
            { schema: { body: z.object({ email: z.string().email() }) } },
            async () => ({ ok: true }),
        )
    })
    t.after(() => app.close())
    const response = await app.inject({
        method: "POST",
        url: "/strict",
        payload: { email: 42 },
    })
    assert.equal(response.statusCode, 400)
    assert.deepEqual(Object.keys(response.json()), ["error"])
    assert.equal(response.json().error, "invalid-request")
    assert.doesNotMatch(response.body, /expected|body\/email/)

    const malformed = await app.inject({
        method: "POST",
        url: "/strict",
        headers: { "content-type": "application/json" },
        payload: "{",
    })
    assert.equal(malformed.statusCode, 400)
    assert.equal(malformed.json().error, "invalid-request")
})

test("an exceeded rate limit answers 429 rate-limited with retry-after", async (t) => {
    const { app } = await appThrowing(new Error("unused"), async (routes) => {
        await routes.register(rateLimit, { global: false })
        routes.get(
            "/limited",
            { config: { rateLimit: { max: 1, timeWindow: "1 minute" } } },
            async () => ({ ok: true }),
        )
    })
    t.after(() => app.close())
    assert.equal((await app.inject({ url: "/limited" })).statusCode, 200)
    const response = await app.inject({ url: "/limited" })
    assert.equal(response.statusCode, 429)
    assert.equal(response.json().error, "rate-limited")
    assert.ok(Number(response.headers["retry-after"]) > 0)
})

test("unknown routes answer 404 not-found", async (t) => {
    const { app } = await appThrowing(new Error("unused"))
    t.after(() => app.close())
    const response = await app.inject({ method: "GET", url: "/nothing-here" })
    assert.equal(response.statusCode, 404)
    assert.equal(response.json().error, "not-found")
})

/** Every `.ts` file under `src`, except tests. */
function sourceFiles(directory: URL): URL[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const url = new URL(
            entry.name + (entry.isDirectory() ? "/" : ""),
            directory,
        )
        if (entry.isDirectory()) return sourceFiles(url)
        return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
            ? [url]
            : []
    })
}

test("every error code the API answers is in the shared list the web client maps", () => {
    const answered = new Set<string>()
    for (const file of sourceFiles(new URL("../", import.meta.url))) {
        const source = readFileSync(file, "utf8")
        for (const match of source.matchAll(/\berror: "([a-z-]+)"/g))
            answered.add(match[1]!)
    }
    assert.ok(answered.size > 20, "the scan finds the API's codes")
    const shared = new Set<string>(ERROR_CODES)
    assert.deepEqual(
        [...answered].filter((code) => !shared.has(code)),
        [],
        "add new codes to api/errorCodes.ts",
    )
    assert.deepEqual(
        [...shared].filter((code) => !answered.has(code)),
        [],
        "remove codes the API no longer answers",
    )
})

test("the shared error-code file imports nothing, so the web bundle never pulls in API code", () => {
    const source = readFileSync(
        new URL("./errorCodes.ts", import.meta.url),
        "utf8",
    )
    assert.doesNotMatch(source, /^\s*import\b/m)
    assert.doesNotMatch(source, /^\s*export\b[^\n]*\bfrom\s/m)
})
