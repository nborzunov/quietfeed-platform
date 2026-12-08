/**
 * Records the responses the RSS and WordPress older-Posts tests replay into
 * `responses/`, with `recorded.json` mapping each request to its status,
 * headers and body file. No credentials are needed.
 *
 *   pnpm --filter api exec tsx src/infrastructure/rss/recordResponses.ts
 *
 * Long text (full post content, episode notes) is shortened so the files stay
 * small; the structure, ids, dates and links are kept as served. Keep the
 * test expectations in step with what was recorded.
 */
import { writeFileSync } from "node:fs"
import {
    wordpressPostsEndpoints,
    wordpressPostsUrl,
} from "../wordpress/wordpressPosts.js"
import { parseRssFeed } from "./rssFeed.js"

const WORDPRESS_FEED = "https://wordpress.org/news/feed/"
const WORDPRESS_POSTS = "https://wordpress.org/news/wp-json/wp/v2/posts"
const BLOG_FEED = "https://blog.rust-lang.org/feed.xml"
const PODCAST_FEED = "https://www.relay.fm/cortex/feed"

type Entry = {
    status: number
    headers: Record<string, string>
    file?: string
}

const KEPT_HEADERS = ["content-type", "x-wp-total", "x-wp-totalpages"]
const directory = new URL("./responses/", import.meta.url)
const manifest: Record<string, Entry> = {}
const bodies = new Map<string, string>()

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
        writeFileSync(new URL(file, directory), shorten(body))
        entry.file = file
    }
    manifest[url] = entry
    console.log(response.status, url)
}

/** Drops full post content and shortens long text elements to 200 characters. */
function shortenXml(xml: string): string {
    return xml
        .replace(/<content:encoded>[\s\S]*?<\/content:encoded>/g, "")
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

function shortenText(text: string): string {
    const cdata = text.match(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/)
    const inner = cdata ? cdata[1]! : text
    // Cut at a word break before any markup or entity, so nothing is left half.
    const plain = inner.replace(/<[^>]*>|&[^;\s]*;?/g, " ").replace(/\s+/g, " ")
    const short = plain.length <= 200 ? plain : `${plain.slice(0, 200)}…`
    const escaped = short.replace(/[<>&]/g, " ").trim()
    return cdata ? `<![CDATA[${escaped}]]>` : escaped
}

await record(WORDPRESS_FEED, "wordpress-feed.xml", shortenXml)
await record(
    `${WORDPRESS_FEED}?paged=2`,
    "wordpress-feed-paged-2.xml",
    shortenXml,
)
// The Atom feed, whose entries polling ids by link.
await record(`${WORDPRESS_FEED}atom/`, "wordpress-feed-atom.xml", shortenXml)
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
writeFileSync(
    new URL("recorded.json", directory),
    `${JSON.stringify(manifest, null, 4)}\n`,
)
