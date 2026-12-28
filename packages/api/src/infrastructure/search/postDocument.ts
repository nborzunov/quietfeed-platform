import { visibleText } from "../../domain/posts/visibleText.js"
import type { Post } from "../../domain/posts/post.js"

/** A Post's search copy, stored under the Post's id. */
export type PostDocument = {
    id: string
    rssLink: string
    title: string
    content: string
    sortAt: string
}

/** Private-use characters Elasticsearch puts around a match; no document holds them. */
export const HIT_START = "\uE000"
export const HIT_END = "\uE001"
const MARKERS = /[\uE000\uE001]/g

export function postDocument(post: Post): PostDocument {
    return {
        id: post.id,
        rssLink: post.rssLink,
        title: post.title.replace(MARKERS, ""),
        content:
            searchableText(post.content) ||
            searchableText(post.summary) ||
            searchableText(post.contentSnippet),
        sortAt: (post.publishedAt ?? new Date(0)).toISOString(),
    }
}

/** A Post's HTML as searchable text, without the marks search adds around a match. */
export function searchableText(html: string): string {
    return visibleText(html).replace(MARKERS, "").replace(/\s+/g, " ").trim()
}
