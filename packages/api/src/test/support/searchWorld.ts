import type { TestContext } from "node:test"
import { searchRoutes } from "../../api/search.js"
import { settingsRoutes } from "../../api/settings.js"
import { deleteAccount } from "../../application/accounts/deleteAccount.js"
import { syncSearchIndex } from "../../application/search/syncSearchIndex.js"
import { Post } from "../../domain/posts/post.js"
import { Source, type SourceKind } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SearchResultView } from "../../api/contracts/index.js"
import { createRouteTestApp } from "./createRouteTestApp.js"
import { featuresOff } from "./featuresOff.js"
import type { TestPostIndex } from "./elasticsearchContainer.js"
import { testStorage } from "./testStorage.js"
import { testUser } from "./testUser.js"

const NOW = new Date("2026-12-24T10:00:00Z")

export const feedOf = (name: string) => `https://${name}.example/feed`

/** What a Post says; the rest does not matter to a search. */
export type PostText = {
    title?: string
    content?: string
    summary?: string
    publishedAt?: Date | null
}

export function searchedPost(source: string, id: string, text: PostText): Post {
    return new Post({
        id,
        rssLink: feedOf(source),
        title: text.title ?? "Untitled",
        link: `https://${source}.example/${encodeURIComponent(id).slice(0, 80)}`,
        ...(text.publishedAt === null
            ? {}
            : { publishedAt: text.publishedAt ?? NOW }),
        content: text.content ?? "",
        contentSnippet: "",
        summary: text.summary ?? "",
    })
}

export type SearchAnswer = {
    status: number
    error?: string
    results: SearchResultView[]
    /** The Posts found, in order. */
    ids: string[]
    count: number
    approximate: boolean
    nextCursor: string | null
}

/**
 * Anna follows Sources a and b, Boris b and c: Source a holds Posts, b videos
 * and c podcasts. Carol alone follows d and Dan alone e. Searches go through the API; `sync` is one run of the
 * `search.sync` job, with its result searchable at once.
 */
export async function searchWorld(t: TestContext, elastic: TestPostIndex) {
    await elastic.reset()
    const kinds: Record<string, SourceKind> = {
        a: "posts",
        b: "video",
        c: "podcast",
        d: "posts",
        e: "posts",
    }
    const storage = await testStorage({
        users: ["anna", "boris", "carol", "dan"].map((id) => testUser(id)),
        sources: Object.entries(kinds).map(
            ([name, kind]) =>
                new Source({
                    rssLink: feedOf(name),
                    title: `Source ${name}`,
                    kind,
                    lastFetchAt: NOW,
                }),
        ),
        subscriptions: [
            ["anna", "a"],
            ["anna", "b"],
            ["boris", "b"],
            ["boris", "c"],
            ["carol", "d"],
            ["dan", "e"],
        ].map(
            ([userId, name]) =>
                new Subscription({ userId: userId!, rssLink: feedOf(name!) }),
        ),
    })
    const deps = {
        changes: storage.searchChanges,
        posts: storage.posts,
        copies: elastic.index,
        log: { warn() {} },
    }
    /** The session cookie is the reader's id. */
    const sessionUserId = async (token: string | undefined) => token
    const app = await createRouteTestApp(
        t,
        searchRoutes({
            deps: { ...featuresOff, ...storage, index: elastic.index },
            sessionUserId,
            requestsPerMinute: 1_000,
        }),
        settingsRoutes({
            pushAvailable: true,
            deps: { ...storage, settings: storage.notificationSettings },
            sessionUserId,
        }),
    )
    return {
        app,
        storage,
        deps,
        async sync() {
            const result = await syncSearchIndex(deps)
            if (!result.unavailable) await elastic.index.refresh()
            return result
        },
        /** Stores Posts of one Source as a crawl does. */
        save(source: string, posts: Record<string, PostText>) {
            return storage.posts.saveAll(
                Object.entries(posts).map(([id, text]) =>
                    searchedPost(source, id, text),
                ),
            )
        },
        async search(
            reader: string,
            q: string,
            options: Record<string, unknown> = {},
        ): Promise<SearchAnswer> {
            const response = await app.inject({
                method: "POST",
                url: "/search/posts",
                headers: { cookie: `session=${reader}` },
                payload: { q, ...options },
            })
            const body = response.json()
            const results: SearchResultView[] = body.results ?? []
            return {
                status: response.statusCode,
                error: body.error,
                results,
                ids: results.map(({ post }) => post.postId),
                count: body.count,
                approximate: body.approximate,
                nextCursor: body.nextCursor ?? null,
            }
        },
        /** Every matching search copy, as `id: title`, whoever may see the Post. */
        async indexed(word: string): Promise<string[]> {
            const { hits } = await elastic.index.search(
                {
                    terms: {
                        words: [word],
                        phrases: [],
                        excluded: { words: [], phrases: [] },
                    },
                    order: "best",
                    titlesOnly: false,
                    similar: false,
                },
                { rssLinks: Object.keys(kinds).map(feedOf), postIds: [] },
                { limit: 50 },
            )
            return hits
                .map(({ postId, title }) => {
                    const text = title?.map((piece) => piece.text).join("")
                    return `${postId}: ${text ?? ""}`
                })
                .toSorted()
        },
        /** Erases the account with every Source only it followed, and their Posts. */
        async deleteAccount(reader: string) {
            const user = testUser(reader)
            await deleteAccount(
                { user, confirmation: user.email },
                {
                    accountData: storage.accountData,
                    transaction: storage.transaction,
                    mailer: { async sendAccountDeleted() {} },
                },
                { info() {}, error() {} },
            )
        },
        async searchInsidePosts(reader: string, text: boolean) {
            const response = await app.inject({
                method: "PUT",
                url: "/settings/search",
                headers: { cookie: `session=${reader}` },
                payload: { text },
            })
            return response.json().settings.search as { text: boolean }
        },
    }
}

/** The parts of a text a search marked. */
export const hits = (pieces: { text: string; hit: boolean }[]) =>
    pieces.filter(({ hit }) => hit).map(({ text }) => text)
