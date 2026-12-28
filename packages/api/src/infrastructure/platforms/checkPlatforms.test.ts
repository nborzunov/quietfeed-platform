import assert from "node:assert/strict"
import { test } from "node:test"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { platformOf, PLATFORM_NAMES } from "../../domain/sources/sourceLink.js"
import {
    checkPlatforms,
    KNOWN_ACCOUNTS,
    type CheckPlatformsDeps,
} from "./checkPlatforms.js"

const item = (id: string, change: Partial<FetchedFeedItem> = {}) => ({
    id,
    title: id,
    link: `https://example.com/${id}`,
    pubDate: "2026-12-28T12:00:00Z",
    content: "",
    contentSnippet: "",
    summary: "",
    ...change,
})
const telegram = KNOWN_ACCOUNTS.telegram.source

/** Every platform answers as expected, but Telegram as `telegramGives`. */
async function check(
    telegramGives: {
        source?: string
        newest?: () => FetchedFeedItem[]
        older?: FetchedFeedItem[]
    } = {},
    missingKeys: CheckPlatformsDeps["missingKeys"] = {},
) {
    let reads = 0
    const checks = await checkPlatforms({
        links: {
            async resolve(link) {
                const known = Object.values(KNOWN_ACCOUNTS).find(
                    (account) => account.link === link,
                )!
                return known.source === telegram
                    ? (telegramGives.source ?? telegram)
                    : known.source
            },
        },
        feeds: {
            async fetch(link) {
                if (link !== telegram)
                    return {
                        title: "Account",
                        fetchedAt: new Date(),
                        items: [item("new")],
                    }
                reads += 1
                return {
                    title: "Telegram",
                    fetchedAt: new Date(),
                    items: telegramGives.newest?.() ?? [item("new")],
                }
            },
        },
        olderPosts: {
            readerFor: (link) => ({
                async readPage() {
                    const items =
                        link === telegram ? telegramGives.older : undefined
                    return { items: items ?? [item("new"), item("old")] }
                },
            }),
        },
        missingKeys,
        secondTryAfterMs: 0,
    })
    const of = (platform: string) => {
        const { result, detail } = checks.find(
            (check) => check.platform === platform,
        )!
        return `${result} (${detail})`
    }
    return { checks, of, reads: () => reads }
}

test("the check has an account of each platform's own", () => {
    for (const name of PLATFORM_NAMES)
        assert.equal(platformOf(KNOWN_ACCOUNTS[name].source), name)
})

test("every platform is read once, and one without its key is skipped (#129)", async () => {
    const { checks, of, reads } = await check(
        {},
        { youtube: "YOUTUBE_API_KEY" },
    )
    assert.deepEqual(
        checks.map(({ platform }) => platform),
        [...PLATFORM_NAMES],
    )
    assert.equal(of("youtube"), "skipped (YOUTUBE_API_KEY is not set)")
    assert.match(of("telegram"), /^works \(1 newest Posts, 2 on/)
    assert.equal(reads(), 1)
})

test("a changed page or answer fails its platform only", async () => {
    const cases: [Parameters<typeof check>[0], RegExp][] = [
        [{ source: "https://t.me/telegram" }, /changed: .* leads to/],
        [{ newest: () => [] }, /changed: no newest Posts/],
        [{ newest: () => [item("new", { pubDate: "" })] }, /changed: .* date/],
        [{ older: [] }, /changed: no older Posts/],
        [{ older: [item("other")] }, /changed: .* other ids/],
        [
            {
                newest: () => {
                    throw new SourceUnavailable("Said 403", 0, false, 403)
                },
            },
            /blocked: Said 403/,
        ],
    ]
    for (const [gives, detail] of cases) {
        const { checks, of } = await check(gives)
        assert.match(of("telegram"), /^failed/)
        assert.match(of("telegram"), detail)
        assert.equal(
            checks.filter(({ result }) => result === "failed").length,
            1,
        )
    }
})

test("a failure that passes on the second try is none", async () => {
    let tries = 0
    const { of } = await check({
        newest: () => {
            tries += 1
            if (tries === 1) throw new SourceUnavailable("No answer")
            return [item("new")]
        },
    })
    assert.match(of("telegram"), /^works/)
})
