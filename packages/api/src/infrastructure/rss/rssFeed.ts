/// <reference path="./rss-parser-utils.d.ts" />
import { Parser as HtmlParser } from "htmlparser2"
import Parser from "rss-parser"
import parserUtils from "rss-parser/lib/utils.js"
import {
    episodeAudioUrl,
    isPodcastFeed,
    type Enclosure,
} from "../../domain/posts/episodeAudio.js"
import { podcastLength } from "../../domain/posts/postLength.js"
import { isCountingPixel } from "./countingPixel.js"
import { firstPictureIn, htmlSnippet } from "./feedHtml.js"
import { feedText } from "./feedText.js"
import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"

type ImageValue =
    | string
    | {
          url?: string
          href?: string
          type?: string
          medium?: string
          $?: { url?: string; href?: string; type?: string; medium?: string }
      }
type RssItem = {
    articles?: unknown[]
    "content:encodedSnippet"?: string
    mediaThumbnail?: ImageValue | ImageValue[]
    mediaContent?: ImageValue | ImageValue[]
    itunesImage?: ImageValue
    enclosures?: { $?: Enclosure }[]
    itunesDuration?: unknown
}
/** RSS gives the generator as text, Atom as text with a `uri` attribute. */
type RssChannel = {
    generator?: string | { _?: string; $?: { uri?: string } }
    "itunes:category"?: unknown
}

/**
 * An RSS or Atom feed as polling reads it, with what older Posts need to
 * recognise the platform behind it: the feed's generator and the website it
 * belongs to (the channel's link).
 */
export interface ParsedRssFeed {
    feed: FetchedFeed
    generator?: string
    siteLink?: string
    /** The feed's artwork, which polling gives an item without its own. */
    feedImage?: string
    /**
     * Polling's ids are the items' links, not guids (`item.guid ?? item.link`):
     * an Atom feed, whose entries carry no guid the parser reads, or a feed
     * whose items have none. In a mixed feed, the items without a guid are
     * matched by link (`RssOlderPosts`).
     */
    idsAreLinks: boolean
}

// The parser makes its snippets through this, slowly for a broken text.
parserUtils.getSnippet = htmlSnippet

/** One for each feed: a feed it crashes on leaves it unable to read the next. */
const newParser = () =>
    new Parser<RssChannel, RssItem>({
        customFields: {
            feed: ["generator", "itunes:category"],
            item: [
                ["media:thumbnail", "mediaThumbnail", { keepArray: true }],
                ["media:content", "mediaContent", { keepArray: true }],
                ["itunes:image", "itunesImage", { keepArray: false }],
                ["itunes:duration", "itunesDuration"],
                ["enclosure", "enclosures", { keepArray: true }],
                ["content:encoded", "articles", { keepArray: true }],
            ],
        },
    })

/** Some sites answer a web page unless a feed is asked for. */
export const FEED_ACCEPT =
    "application/rss+xml, application/atom+xml, application/xml, text/xml"

/**
 * Reads and parses a feed through the Source transport. Throws
 * `SourceUnavailable` from the transport when the provider refuses it.
 */
export async function readRssFeed(
    fetchPage: typeof fetch,
    url: string,
    signal?: AbortSignal,
): Promise<ParsedRssFeed> {
    const response = await fetchPage(url, {
        headers: {
            accept: FEED_ACCEPT,
        },
        signal: signal ?? AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error("This RSS feed could not be read")
    return parseRssFeed(await response.text(), url)
}

/** Parses a feed; each item's id is its guid, or its link without one. */
export async function parseRssFeed(
    xml: string,
    rssLink: string,
): Promise<ParsedRssFeed> {
    const feed = await newParser().parseString(xml)
    const items: FetchedFeedItem[] = []
    const feedImage = imageUrl(feed.itunes?.image) ?? imageUrl(feed.image?.url)
    const sourceImage = feedImage ?? websiteFavicon(feed.link, rssLink)

    for (const item of feed.items) {
        const id = item.guid ?? item.link
        if (!id) continue
        const article = articleOf(item)
        const itemImage =
            imageUrl(item.mediaThumbnail) ??
            imageUrl(item.mediaContent) ??
            imageUrl(item.itunesImage) ??
            imageUrl(
                item.enclosure?.type?.startsWith("image/")
                    ? item.enclosure.url
                    : undefined,
            ) ??
            imageFromHtml(item.content ?? "") ??
            article?.image ??
            imageFromHtml(item.summary ?? "")
        const audioUrl = audioOf(item)
        const lengthSeconds = audioUrl
            ? podcastLength(plainText(item.itunesDuration))
            : undefined
        items.push({
            id,
            title: item.title ?? "",
            link: item.link ?? "",
            pubDate: item.pubDate ?? "",
            content: article?.content ?? item.content ?? "",
            contentSnippet:
                article?.contentSnippet ?? item.contentSnippet ?? "",
            summary: item.summary ?? "",
            ...((itemImage ?? feedImage)
                ? { imageUrl: itemImage ?? feedImage }
                : {}),
            ...(audioUrl ? { audioUrl } : {}),
            ...(lengthSeconds ? { lengthSeconds } : {}),
        })
    }

    const generator = generatorOf(feed.generator)
    return {
        feed: {
            title: feed.title,
            kind: isPodcastFeed({
                itunesCategory: feed["itunes:category"] !== undefined,
                items,
            })
                ? "podcast"
                : "posts",
            ...(sourceImage ? { imageUrl: sourceImage } : {}),
            fetchedAt: new Date(),
            items,
        },
        ...(generator ? { generator } : {}),
        ...(feedImage ? { feedImage } : {}),
        idsAreLinks:
            isAtom(xml) ||
            (feed.items.length > 0 && feed.items.every((item) => !item.guid)),
        ...(typeof feed.link === "string" && feed.link.trim()
            ? { siteLink: feed.link.trim() }
            : {}),
    }
}

/** The first audio file attached to an item. */
function audioOf(item: RssItem): string | undefined {
    for (const { $: enclosure } of item.enclosures ?? []) {
        const audioUrl = enclosure && episodeAudioUrl(enclosure)
        if (audioUrl) return audioUrl
    }
    return undefined
}

/** The article a feed gives in place of an item's description. */
function articleOf(item: RssItem & { content?: string }) {
    const html = item.content ? "" : plainText(item.articles?.[0])
    if (!html) return undefined
    const { contentSnippet } = feedText(item["content:encodedSnippet"] ?? "")
    return { ...readArticle(html), contentSnippet }
}

/** An element's text; none when it holds elements, whose place in it is lost. */
function plainText(node: unknown): string {
    if (!isRecord(node)) return typeof node === "string" ? node : ""
    const { _: text, $: _attributes, ...elements } = node
    return Object.keys(elements).length === 0 ? plainText(text) : ""
}

/** Reads tags without tracking which are open, slow when thousands are. */
class TagReader extends HtmlParser {
    protected override isVoidElement(): boolean {
        return true
    }
}

/**
 * An article without the invisible pictures that count its readers, and its
 * first picture that can be shown.
 */
export function readArticle(html: string): { content: string; image?: string } {
    let content = ""
    let from = 0
    let image: string | undefined
    const reader = new TagReader({
        onopentag(name, attributes) {
            if (name !== "img") return
            if (isCountingPixel(attributes)) {
                content += html.slice(from, reader.startIndex)
                from = reader.endIndex + 1
            } else image ??= imageUrl(attributes.src)
        },
    })
    reader.end(html)
    return { content: content + html.slice(from), image }
}

/**
 * An Atom document: its root is `<feed>`, not `<rss>` or RDF. Skips the
 * prolog (declaration, processing instructions, comments, a doctype with
 * its internal subset) in one pass.
 */
function isAtom(xml: string): boolean {
    let at = 0
    for (;;) {
        while (at < xml.length && /[\s\uFEFF]/.test(xml[at]!)) at++
        if (xml.startsWith("<?", at)) at = after(xml, "?>", at)
        else if (xml.startsWith("<!--", at)) at = after(xml, "-->", at)
        else if (xml.startsWith("<!", at)) at = afterDoctype(xml, at)
        else break
        if (at < 0) return false
    }
    const root = /^<([A-Za-z][\w:.-]*)/.exec(xml.slice(at, at + 200))?.[1]
    return root === "feed" || root?.endsWith(":feed") === true
}

function after(xml: string, end: string, from: number): number {
    const found = xml.indexOf(end, from)
    return found < 0 ? -1 : found + end.length
}

/** Past a `<!DOCTYPE …>`, its `[…]` internal subset, quotes, comments and instructions included. */
function afterDoctype(xml: string, from: number): number {
    let depth = 0
    for (let at = from + 2; at < xml.length; at++) {
        const char = xml[at]
        if (char === '"' || char === "'") {
            at = xml.indexOf(char, at + 1)
            if (at < 0) return -1
        } else if (xml.startsWith("<?", at)) {
            at = xml.indexOf("?>", at + 2)
            if (at < 0) return -1
            at += 1
        } else if (xml.startsWith("<!--", at)) {
            at = xml.indexOf("-->", at + 4)
            if (at < 0) return -1
            at += 2
        } else if (char === "[") depth++
        else if (char === "]") depth--
        else if (char === ">" && depth <= 0) return at + 1
    }
    return -1
}

function generatorOf(value: RssChannel["generator"]): string | undefined {
    if (typeof value === "string") return value.trim() || undefined
    if (!isRecord(value)) return undefined
    const parts = [value._, value.$?.uri].filter(
        (part): part is string => typeof part === "string" && part.length > 0,
    )
    return parts.length > 0 ? parts.join(" ") : undefined
}

function websiteFavicon(
    websiteLink: unknown,
    rssLink: string,
): string | undefined {
    for (const candidate of [websiteLink, rssLink]) {
        if (typeof candidate !== "string") continue
        try {
            const url = new URL(candidate)
            if (url.protocol !== "https:" && url.protocol !== "http:") continue
            return `https://${url.host}/favicon.ico`
        } catch {
            // Try the feed URL when the website link is malformed.
        }
    }
    return undefined
}

function imageUrl(value: unknown): string | undefined {
    const values = Array.isArray(value) ? value : [value]
    for (const entry of values) {
        const candidates =
            typeof entry === "string"
                ? [entry]
                : isRecord(entry)
                  ? [entry, isRecord(entry.$) ? entry.$ : undefined]
                  : []
        for (const candidate of candidates) {
            const value =
                typeof candidate === "string"
                    ? candidate
                    : isRecord(candidate)
                      ? (candidate.url ?? candidate.href)
                      : undefined
            const type = isRecord(candidate) ? candidate.type : undefined
            const medium = isRecord(candidate) ? candidate.medium : undefined
            if (typeof value !== "string") continue
            if (typeof type === "string" && !type.startsWith("image/")) continue
            if (typeof medium === "string" && medium !== "image") continue
            try {
                const url = new URL(value.trim())
                if (url.protocol === "https:") return url.toString()
            } catch {
                // Ignore malformed image URLs from feed metadata.
            }
        }
    }
    return undefined
}

/** The first https image in an HTML fragment, as polling picks an item's artwork. */
export function imageFromHtml(value: string): string | undefined {
    return imageUrl(firstPictureIn(value)?.replaceAll("&amp;", "&"))
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}
