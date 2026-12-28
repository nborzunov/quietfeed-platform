import { InvalidPageCursor } from "../../domain/pagination.js"
import {
    SEARCH_ORDERS,
    type Piece,
    type PostSearchIndex,
    type SearchOrder,
    type SearchPosition,
} from "../../domain/search/postSearchIndex.js"
import { parseSearchQuery } from "../../domain/search/searchQuery.js"
import type { SearchSettingsRepository } from "../../domain/search/searchSettingsRepository.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ArchivedImageReader } from "../images/archivedImages.js"
import { listedItems, type PostListItem } from "../posts/postLists.js"
import { getSearchSettings } from "../settings/searchSettings.js"

export interface SearchPostsDeps {
    index: PostSearchIndex
    userPosts: Pick<UserPostRepository, "searchableBy" | "listByIds">
    searchSettings: SearchSettingsRepository
    archivedImages: ArchivedImageReader
}

export type SearchPostsInput = {
    userId: string
    /** As typed; `parseSearchQuery` reads it. */
    text: string
    kind?: SourceKind
    rssLink?: string
    order: SearchOrder
    limit: number
    cursor?: string
    /** The reader gave up: the index stops too. */
    signal?: AbortSignal
}

export type FoundPost = { post: PostListItem; title: Piece[]; excerpt: Piece[] }

export type FoundPosts = {
    results: FoundPost[]
    nextCursor: string | null
    /** Every match, not only this page's. */
    count: number
    /** Nothing matched exactly; these are only similar. */
    approximate: boolean
}

const NOTHING: FoundPosts = {
    results: [],
    nextCursor: null,
    count: 0,
    approximate: false,
}

/**
 * Global search: PostgreSQL says what this reader may see, the index finds and
 * ranks inside that, and PostgreSQL loads the Posts, so one that is gone never
 * shows however old the index is. Throws `InvalidPageCursor` for a cursor of
 * another search order or text setting, and `SearchUnavailable`.
 */
export async function searchPosts(
    input: SearchPostsInput,
    deps: SearchPostsDeps,
): Promise<FoundPosts> {
    const { userId, order } = input
    const terms = parseSearchQuery(input.text)
    if (!terms) return NOTHING
    const titlesOnly = !(await getSearchSettings(userId, deps)).text
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined
    if (cursor && (cursor.order !== order || cursor.titlesOnly !== titlesOnly))
        throw new InvalidPageCursor()

    const visible = await deps.userPosts.searchableBy(userId, {
        kind: input.kind,
        rssLink: input.rssLink,
    })
    if (visible.rssLinks.length === 0 && visible.postIds.length === 0)
        return NOTHING

    const find = (similar: boolean) =>
        deps.index.search(
            { terms, order, titlesOnly, similar },
            visible,
            { limit: input.limit, after: cursor?.position },
            input.signal,
        )
    let approximate = cursor?.approximate ?? false
    let found = await find(approximate)
    const hasWord = terms.words.length > 0 || terms.beginning !== undefined
    if (!cursor && found.total === 0 && hasWord) {
        found = await find(true)
        approximate = found.total > 0
    }

    const items = new Map(
        (
            await listedItems(
                await deps.userPosts.listByIds(
                    userId,
                    found.hits.map(({ postId }) => postId),
                ),
                deps.archivedImages,
            )
        ).map((item) => [item.postId, item]),
    )
    return {
        results: found.hits.flatMap(({ postId, title, excerpt }) => {
            const post = items.get(postId)
            if (!post) return []
            return {
                post,
                title: title ?? [{ text: post.title, hit: false }],
                excerpt,
            }
        }),
        nextCursor: found.next
            ? encodeCursor({
                  order,
                  titlesOnly,
                  approximate,
                  position: found.next,
              })
            : null,
        count: found.total,
        approximate,
    }
}

/** Where a page ended, with what must stay the same for the next one to follow it. */
type Cursor = {
    order: SearchOrder
    titlesOnly: boolean
    approximate: boolean
    position: SearchPosition
}

function encodeCursor(cursor: Cursor): string {
    return Buffer.from(
        JSON.stringify([
            cursor.order,
            cursor.titlesOnly,
            cursor.approximate,
            cursor.position,
        ]),
    ).toString("base64url")
}

/** Throws InvalidPageCursor for anything `encodeCursor` did not produce. */
function decodeCursor(cursor: string): Cursor {
    let value: unknown
    try {
        value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    } catch {
        throw new InvalidPageCursor()
    }
    if (!Array.isArray(value) || value.length !== 4)
        throw new InvalidPageCursor()
    const [name, titlesOnly, approximate, position] = value as unknown[]
    const order = SEARCH_ORDERS.find((known) => known === name)
    if (
        !order ||
        typeof titlesOnly !== "boolean" ||
        typeof approximate !== "boolean" ||
        !isPosition(order, position)
    )
        throw new InvalidPageCursor()
    return { order, titlesOnly, approximate, position }
}

/** The sort values of an order: a score for the best match, then time and id. */
function isPosition(
    order: SearchOrder,
    value: unknown,
): value is SearchPosition {
    const numbers = order === "best" ? 2 : 1
    return (
        Array.isArray(value) &&
        value.length === numbers + 1 &&
        value.slice(0, numbers).every(Number.isFinite) &&
        typeof value[numbers] === "string"
    )
}
