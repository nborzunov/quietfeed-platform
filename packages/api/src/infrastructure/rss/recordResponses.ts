/**
 * Records the responses the RSS, WordPress and Substack older-Posts tests replay into
 * `responses/`, with `recorded.json` mapping each request to its status,
 * headers and body file. No credentials are needed.
 *
 *   pnpm --filter api exec tsx src/infrastructure/rss/recordResponses.ts
 *
 * With `substack` or `audio` it records only the Substack responses, or only
 * the feeds with audio that are no podcast, keeping the rest of
 * `recorded.json` as it is.
 *
 * Long text (full post content, episode notes) is shortened so the files stay
 * small; the structure, ids, dates and links are kept as served. Keep the
 * test expectations in step with what was recorded.
 */
import { readFileSync, writeFileSync } from "node:fs"
import {
    wordpressPostsEndpoints,
    wordpressPostsUrl,
} from "../wordpress/wordpressPosts.js"
import { substackArchiveUrl } from "../substack/substackArchive.js"
import { parseRssFeed } from "./rssFeed.js"

const WORDPRESS_FEED = "https://wordpress.org/news/feed/"
const WORDPRESS_POSTS = "https://wordpress.org/news/wp-json/wp/v2/posts"
const BLOG_FEED = "https://blog.rust-lang.org/feed.xml"
const PODCAST_FEED = "https://www.relay.fm/cortex/feed"
/** A publication on `*.substack.com`, free posts only. */
const SUBSTACK_FEED = "https://simonw.substack.com/feed"
const SUBSTACK_ARCHIVE = "https://simonw.substack.com/api/v1/archive"
/** A publication on its own domain, with paywalled posts. */
const SUBSTACK_DOMAIN_FEED = "https://www.slowboring.com/feed"
const SUBSTACK_DOMAIN_ARCHIVE = "https://www.slowboring.com/api/v1/archive"

/** A publication that reads some articles aloud, and one whose newest are mostly audio. */
const SUBSTACK_VOICEOVERS = "https://heathercoxrichardson.substack.com/feed"
const SUBSTACK_MOSTLY_AUDIO = "https://www.dwarkesh.com/feed"

type Entry = {
    status: number
    headers: Record<string, string>
    file?: string
}

const KEPT_HEADERS = ["content-type", "x-wp-total", "x-wp-totalpages"]
const directory = new URL("./responses/", import.meta.url)
const onlySubstack = process.argv.includes("substack")
const onlyAudio = process.argv.includes("audio")
const manifest: Record<string, Entry> =
    onlySubstack || onlyAudio
        ? (JSON.parse(
              readFileSync(new URL("recorded.json", directory), "utf8"),
          ) as Record<string, Entry>)
        : {}
const bodies = new Map<string, string>()
/** Body files to write, only once every request has been recorded. */
const files = new Map<string, string>()

async function record(
    url: string,
    file: string,
    shorten: (body: string) => string = (body) => body,
) {
    const response = await fetch(url, {
        headers: { "user-agent": "media-crawler-tests" },
    })
    const headers: Record<string, string> = {}
    for (const name of KEPT_HEADERS) {
        const value = response.headers.get(name)
        if (value !== null) headers[name] = value
    }
    const body = await response.text()
    bodies.set(url, body)
    const entry: Entry = { status: response.status, headers }
    if (body.length > 0 && response.status !== 404) {
        files.set(file, shorten(body))
        entry.file = file
    }
    manifest[url] = entry
    console.log(response.status, url)
}

/** Drops full post content and people's addresses, and shortens long text elements to 200 characters. */
function shortenXml(xml: string): string {
    return xml
        .replace(/<content:encoded>[\s\S]*?<\/content:encoded>/g, "")
        .replace(
            /<(itunes:email|googleplay:owner|googleplay:email|webMaster)>[\s\S]*?<\/\1>/g,
            "",
        )
        .replace(
            /<(description|itunes:summary|itunes:subtitle|content|summary)(\s[^>]*)?>([\s\S]*?)<\/\1>/g,
            (
                _match,
                tag: string,
                attributes: string | undefined,
                text: string,
            ) => `<${tag}${attributes ?? ""}>${shortenText(text)}</${tag}>`,
        )
}

/** Shortens each post's excerpt the same way. */
function shortenPosts(json: string): string {
    const posts = JSON.parse(json) as { excerpt?: { rendered: string } }[]
    for (const post of posts)
        if (post.excerpt)
            post.excerpt.rendered = `<p>${shortenText(post.excerpt.rendered)}</p>\n`
    return `${JSON.stringify(posts, null, 1)}\n`
}

/** Records a feed that is not WordPress, and its API probes, which find nothing. */
async function recordOther(feed: string, name: string) {
    await record(feed, `${name}-feed.xml`, shortenXml)
    const parsed = await parseRssFeed(bodies.get(feed)!, feed)
    for (const endpoint of wordpressPostsEndpoints(
        parsed.siteLink,
        feed,
        false,
    ))
        await record(wordpressPostsUrl(endpoint, 1), `${name}-posts.html`)
}

/** The archive fields a Post needs, and each post's audience and type. */
const ARCHIVE_FIELDS = [
    "id",
    "slug",
    "type",
    "audience",
    "canonical_url",
    "title",
    "subtitle",
    "description",
    "post_date",
    "cover_image",
]

/** Keeps only `ARCHIVE_FIELDS` of each archive post. */
function shortenArchive(json: string): string {
    const page = JSON.parse(json) as {
        posts: Record<string, unknown>[]
        nextCursor?: string | null
    }
    const posts = page.posts.map((post) =>
        Object.fromEntries(
            ARCHIVE_FIELDS.filter((field) => field in post).map((field) => [
                field,
                post[field],
            ]),
        ),
    )
    return `${JSON.stringify({ posts, nextCursor: page.nextCursor ?? null }, null, 1)}\n`
}

/**
 * Records a publication's archive pages 1 and 2 and its last page, walking
 * the pages between (one a second) without keeping them.
 */
async function recordArchive(endpoint: string, name: string) {
    let after: string | undefined
    for (let page = 1; ; page++) {
        const url = substackArchiveUrl(endpoint, after)
        const response = await fetch(url, {
            headers: { "user-agent": "media-crawler-tests" },
        })
        const body = await response.text()
        // A rate limit or an error page mid-walk would be taken for the end.
        if (!response.ok)
            throw new Error(`${response.status} for ${url}: record again later`)
        const next = (JSON.parse(body) as { nextCursor?: string | null })
            .nextCursor
        if (page <= 2 || !next) {
            const file = `${name}-archive-${page <= 2 ? page : "last"}.json`
            files.set(file, shortenArchive(body))
            manifest[url] = {
                status: response.status,
                headers: {
                    "content-type": response.headers.get("content-type") ?? "",
                },
                file,
            }
            console.log(response.status, url)
        }
        if (!next) return
        after = next
        await new Promise((resolve) => setTimeout(resolve, 1000))
    }
}

function shortenText(text: string): string {
    const cdata = text.match(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/)
    const inner = cdata ? cdata[1]! : text
    // Cut at a word break before any markup or entity, so nothing is left half.
    const plain = inner.replace(/<[^>]*>|&[^;\s]*;?/g, " ").replace(/\s+/g, " ")
    const short = plain.length <= 200 ? plain : `${plain.slice(0, 200)}…`
    const escaped = short.replace(/[<>&]/g, " ").trim()
    return cdata ? `<![CDATA[${escaped}]]>` : escaped
}

async function recordSubstack() {
    // The pages after the first are keyed by cursors that change as posts
    // are published: drop the old ones before recording new ones.
    for (const url of Object.keys(manifest))
        if (
            url.startsWith(`${SUBSTACK_ARCHIVE}?`) ||
            url.startsWith(`${SUBSTACK_DOMAIN_ARCHIVE}?`)
        )
            delete manifest[url]
    await record(SUBSTACK_FEED, "substack-feed.xml", shortenXml)
    await recordArchive(SUBSTACK_ARCHIVE, "substack")
    await record(SUBSTACK_DOMAIN_FEED, "substack-domain-feed.xml", shortenXml)
    await record(
        substackArchiveUrl(SUBSTACK_DOMAIN_ARCHIVE, undefined),
        "substack-domain-archive-1.json",
        shortenArchive,
    )
}

/** Feeds with audio that are no podcast; a podcast is recorded above. */
async function recordAudio() {
    await record(
        SUBSTACK_VOICEOVERS,
        "substack-voiceovers-feed.xml",
        shortenXml,
    )
    await record(
        SUBSTACK_MOSTLY_AUDIO,
        "substack-mostly-audio-feed.xml",
        shortenXml,
    )
}

async function recordAll() {
    await record(WORDPRESS_FEED, "wordpress-feed.xml", shortenXml)
    await record(
        `${WORDPRESS_FEED}?paged=2`,
        "wordpress-feed-paged-2.xml",
        shortenXml,
    )
    // The Atom feed, whose entries polling ids by link.
    await record(
        `${WORDPRESS_FEED}atom/`,
        "wordpress-feed-atom.xml",
        shortenXml,
    )
    // Page 13 lists posts whose guid WordPress escapes (`&#038;`) in both answers.
    await record(
        `${WORDPRESS_FEED}?paged=13`,
        "wordpress-feed-paged-13.xml",
        shortenXml,
    )
    await record(
        `${WORDPRESS_FEED}?paged=1000`,
        "wordpress-feed-paged-past-end.xml",
    )
    await record(
        wordpressPostsUrl(WORDPRESS_POSTS, 1),
        "wordpress-posts-page-1.json",
        shortenPosts,
    )
    await record(
        wordpressPostsUrl(WORDPRESS_POSTS, 2),
        "wordpress-posts-page-2.json",
        shortenPosts,
    )
    await record(
        wordpressPostsUrl(WORDPRESS_POSTS, 1000),
        "wordpress-posts-past-end.json",
    )
    await recordOther(BLOG_FEED, "blog")
    await recordOther(PODCAST_FEED, "podcast")
    await recordSubstack()
    await recordAudio()
}

if (onlySubstack) await recordSubstack()
else if (onlyAudio) await recordAudio()
else await recordAll()
for (const [file, body] of files) writeFileSync(new URL(file, directory), body)
writeFileSync(
    new URL("recorded.json", directory),
    `${JSON.stringify(manifest, null, 4)}\n`,
)
