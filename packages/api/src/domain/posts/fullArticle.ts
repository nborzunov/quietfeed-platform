import { platformAt, platformOf } from "../sources/sourceLink.js"
import type { SourceKind } from "../sources/source.js"
import { visibleText } from "./visibleText.js"

/**
 * Where loading a Post's full article from its page stands: `none` means the
 * page has nothing better than the feed's text, or refuses us, for good;
 * `failed` may be tried again.
 */
export const ARTICLE_STATES = ["loading", "ready", "none", "failed"] as const
export type ArticleState = (typeof ARTICLE_STATES)[number]

/** Times one Post's page is asked for before the feed's text is all there is. */
export const ARTICLE_TRIES = 3
/** How long after a failure an opening may ask again. */
export const ARTICLE_RETRY_MS = 60 * 60 * 1000
/** A load that took this long was lost with its server. */
export const ARTICLE_LOST_MS = 2 * 60 * 1000

/** The recent Posts that show what a Source sends. */
export const RECENT_POSTS = 10
/** Feeds that send the start of an article send less than this, in characters. */
const SUMMARY_LENGTH = 1_000
/** How many of the recent Posts have to be short; feeds slip in an odd long one. */
const MOSTLY = 0.8
/** A picture with this little text is the Post itself: a comic, a photo. */
const CAPTION_LENGTH = 40
/** An article adds at least this much to the summary, and half of it again. */
const CLEARLY_LONGER = { by: 500, times: 1.5 }

type Text = { content: string; summary: string }

const feedLength = (post: Text) =>
    visibleText(post.content || post.summary).length

/** The feed sent the start of the article, or less. */
export function isSummary(post: Text): boolean {
    const length = feedLength(post)
    if (length < CAPTION_LENGTH && /<img\b/i.test(post.content)) return false
    return length < SUMMARY_LENGTH
}

/**
 * Whether a Post can have its article loaded: never a social account's, a
 * video's or a podcast's, nor a link to one of those platforms.
 */
export function canHaveArticle(
    post: Text & { rssLink: string; link: string },
    kind: SourceKind | undefined,
): boolean {
    if (kind === "video" || kind === "podcast") return false
    if (platformOf(post.rssLink) || !URL.canParse(post.link)) return false
    const link = new URL(post.link)
    if (link.protocol !== "https:" && link.protocol !== "http:") return false
    return !platformAt(link) && isSummary(post)
}

/**
 * Whether a Source is summary-only, by its newest Posts: most of them are
 * short. One whose article was loaded was short as the feed sent it.
 */
export function isSummaryOnly(
    recent: readonly (Text & { article?: ArticleState })[],
): boolean {
    const short = recent.filter(
        (post) => post.article === "ready" || isSummary(post),
    )
    return recent.length > 0 && short.length >= recent.length * MOSTLY
}

const words = new Intl.Segmenter(undefined, { granularity: "word" })

/** The words of a text that say something, in any script. */
function wordsOf(text: string): Set<string> {
    const found = new Set<string>()
    for (const { segment, isWordLike } of words.segment(text.toLowerCase()))
        if (isWordLike && (segment.length > 3 || /[^\0-\x7f]/.test(segment)))
            found.add(segment)
    return found
}

/**
 * Whether what a Post's page holds replaces the feed's text: it is clearly
 * longer, and about the Post. A paywall or an error page is short; a consent
 * page may be long, but does not speak of the Post's title.
 */
export function replacesSummary(
    post: Text & { title: string },
    page: { title: string; content: string },
): boolean {
    const text = visibleText(page.content)
    const known = feedLength(post)
    if (
        text.length < known + CLEARLY_LONGER.by ||
        text.length < known * CLEARLY_LONGER.times
    )
        return false
    const title = wordsOf(visibleText(post.title))
    const there = wordsOf(`${page.title} ${text}`)
    const shared = [...title].filter((word) => there.has(word))
    return shared.length >= title.size / 2
}
