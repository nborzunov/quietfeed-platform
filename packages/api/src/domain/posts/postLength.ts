import { carriesShortPosts } from "../sources/sourceLink.js"
import type { SourceKind } from "../sources/source.js"
import { isSummary, isSummaryOnly, RECENT_POSTS } from "./fullArticle.js"
import { newestFirst, Post } from "./post.js"
import { youtubeVideo } from "../sources/youtubeVideo.js"
import { visibleText } from "./visibleText.js"

/** Longer than any real Post; a feed that says more is wrong. */
const LONGEST_SECONDS = 100 * 60 * 60

/** A length as it is stored, in whole seconds; undefined when it says nothing. */
export function lengthInSeconds(seconds: number): number | undefined {
    const whole = Math.round(seconds)
    return whole > 0 && whole <= LONGEST_SECONDS ? whole : undefined
}

/** The seconds in a podcast feed's `itunes:duration`: `HH:MM:SS`, `MM:SS` or seconds. */
export function podcastLength(text: string): number | undefined {
    const trimmed = text.trim()
    if (!/^\d{1,6}(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(trimmed)) return undefined
    return lengthInSeconds(
        trimmed
            .split(":")
            .reduce((total, part) => total * 60 + Number(part), 0),
    )
}

/** The seconds in an ISO 8601 duration, as YouTube gives it: `PT1H2M3S`, `P1DT5M`. */
export function isoLength(text: string): number | undefined {
    const [, days = 0, hours = 0, minutes = 0, seconds = 0] =
        /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text) ?? []
    return lengthInSeconds(
        ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 +
            Number(seconds),
    )
}

/** Words a minute, and characters a minute for scripts written without spaces. */
const WORDS_A_MINUTE = 230
const CHARACTERS_A_MINUTE = 500
/** Kana and Chinese characters. */
const WITHOUT_SPACES = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g

/**
 * The seconds reading an article's text takes; undefined without words.
 * Migration 0029 worked it out the same way for the Posts stored before it.
 */
export function readingLength(html: string): number | undefined {
    const text = visibleText(html)
    const characters = text.match(WITHOUT_SPACES)?.length ?? 0
    const words = text.replace(WITHOUT_SPACES, " ").match(/\S+/g)?.length ?? 0
    return lengthInSeconds(
        Math.ceil(
            (words * 60) / WORDS_A_MINUTE +
                (characters * 60) / CHARACTERS_A_MINUTE,
        ),
    )
}

/**
 * Posts of one answer with the time their articles take to read. A summary
 * says nothing about its article, so in a summary-only Source short Posts stay
 * without a length until the article is loaded. Videos and episodes keep what
 * their platform said, and so does a Post that links to a YouTube video.
 */
export function withReadingLengths(
    posts: readonly Post[],
    kind: SourceKind | undefined,
): Post[] {
    if (kind === "video" || kind === "podcast") return [...posts]
    const recent = newestFirst(posts).slice(0, RECENT_POSTS)
    const isSocial = posts.some(({ rssLink }) => carriesShortPosts(rssLink))
    const summaries = !isSocial && isSummaryOnly(recent)
    return posts.map((post) => {
        if (youtubeVideo(post.link)) return post
        if (summaries && isSummary(post)) return post
        const lengthSeconds = readingLength(post.content || post.summary)
        return new Post({ ...post, lengthSeconds })
    })
}
