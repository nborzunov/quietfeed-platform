import {
    SearchUnavailable,
    type PostSearchIndex,
    type SearchHits,
    type SearchPage,
    type SearchPosition,
    type SearchQuery,
    type SearchVisibility,
} from "../../domain/search/postSearchIndex.js"
import type {
    CopyOutcome,
    PostCopies,
    PostCopy,
} from "../../application/search/syncSearchIndex.js"
import type { SearchIndexBuild } from "../../application/search/rebuildSearchIndex.js"
import type { Post } from "../../domain/posts/post.js"
import { errorType, type ElasticsearchClient } from "./elasticsearchClient.js"
import { postDocument } from "./postDocument.js"
import {
    definitionVersion,
    postIndexDefinition,
} from "./postIndexDefinition.js"
import { pieces, postSearchRequest } from "./postSearchRequest.js"

const SEARCH_TIMEOUT_MS = 3_000
const MAX_BULK_BYTES = 5 * 1024 * 1024

type Write = {
    action: "index" | "create" | "delete"
    postId: string
    /** Refuses a write older than what the index holds. */
    revision?: number
    post?: Post
}
/** `missing`: the alias went away since it was looked up. */
type WriteOutcome = "done" | "refused" | "missing"

type BulkItem = { status: number; error?: { type?: string } }

/**
 * The Posts' search copies. Everything goes through two aliases: `<name>-live`,
 * which readers search, and `<name>-building` while a rebuild fills a new index.
 */
export class ElasticsearchPostIndex
    implements PostSearchIndex, PostCopies, SearchIndexBuild
{
    readonly #live: string
    readonly #building: string

    constructor(
        private readonly client: ElasticsearchClient,
        /** Tests share one node, each file under its own name. */
        private readonly name = "posts",
    ) {
        this.#live = `${name}-live`
        this.#building = `${name}-building`
    }

    async search(
        query: SearchQuery,
        visible: SearchVisibility,
        page: SearchPage,
        signal?: AbortSignal,
    ): Promise<SearchHits> {
        const { status, body } = await this.client.request(
            "POST",
            `/${this.#live}/_search`,
            {
                // One more than the page, to know whether another follows.
                body: postSearchRequest(query, visible, {
                    ...page,
                    limit: page.limit + 1,
                }),
                timeoutMs: SEARCH_TIMEOUT_MS,
                signal,
            },
        )
        if (status === 404)
            throw new SearchUnavailable("there is no live index")
        if (status !== 200)
            throw new Error(
                `Elasticsearch refused a search: ${errorType(body)}`,
            )
        const { hits, total } = (
            body as {
                hits: {
                    total: { value: number }
                    hits: {
                        _id: string
                        sort: SearchPosition
                        highlight?: { title?: string[]; content?: string[] }
                    }[]
                }
            }
        ).hits
        const shown = hits.slice(0, page.limit)
        return {
            hits: shown.map(({ _id, highlight }) => ({
                postId: _id,
                ...(highlight?.title?.[0]
                    ? { title: pieces(highlight.title[0]) }
                    : {}),
                excerpt: pieces(highlight?.content?.[0] ?? ""),
            })),
            total: total.value,
            next: hits.length > page.limit ? shown.at(-1)!.sort : null,
        }
    }

    async write(copies: PostCopy[]): Promise<CopyOutcome[]> {
        const aliases = await this.#indexesByAlias()
        // Looked up after the caller read the changes: a rebuild that starts
        // later reads these Posts itself.
        const targets = [this.#live, this.#building].filter((alias) =>
            aliases.has(alias),
        )
        if (targets.length === 0)
            throw new SearchUnavailable("there is no index to write to")
        const writes = copies.map(({ postId, revision, post }): Write => ({
            action: post ? "index" : "delete",
            postId,
            revision,
            ...(post ? { post } : {}),
        }))
        const outcomes = await Promise.all(
            targets.map((alias) => this.#bulk(alias, writes)),
        )
        return copies.map((_, index) => {
            const each = outcomes.map((target) => target[index]!)
            if (each.includes("refused")) return "refused"
            return each.includes("missing") ? "later" : "written"
        })
    }

    async state(): Promise<"current" | "outdated"> {
        const { status, body } = await this.client.request(
            "GET",
            `/${this.#live}/_mapping`,
        )
        if (status !== 200)
            throw new SearchUnavailable("there is no live index")
        const [index] = Object.values(
            body as Record<
                string,
                { mappings: { _meta?: { version?: string } } }
            >,
        )
        return index?.mappings._meta?.version === definitionVersion
            ? "current"
            : "outdated"
    }

    /** Makes everything written so far searchable now. */
    async refresh(): Promise<void> {
        await this.client.request("POST", `/${this.#live}/_refresh`)
    }

    async abandonBuilding(): Promise<void> {
        const index = (await this.#indexesByAlias()).get(this.#building)
        if (!index) return
        // A switch whose answer was lost may still happen: only one of the two
        // can take the alias away, and the other then does nothing.
        const { status, body } = await this.client.request(
            "POST",
            "/_aliases",
            {
                body: { actions: [this.#noLongerBuilding(index)] },
            },
        )
        if (status === 404) return
        if (status !== 200)
            throw new Error(
                `Elasticsearch refused: ${status} ${errorType(body)}`,
            )
        await this.#remove(index)
    }

    async startBuilding(): Promise<void> {
        await this.abandonBuilding()
        await this.#expectOk(
            this.client.request("PUT", `/${this.name}-${Date.now()}`, {
                body: {
                    ...postIndexDefinition,
                    aliases: { [this.#building]: {} },
                },
            }),
        )
    }

    /** `create` leaves a Post alone that is there: the sync job wrote it, or a newer text. */
    async addToBuilding(posts: Post[]): Promise<string[]> {
        const outcomes = await this.#bulk(
            this.#building,
            posts.map((post) => ({ action: "create", postId: post.id, post })),
        )
        this.#expectBuilding(outcomes)
        return posts
            .filter((_, index) => outcomes[index] === "refused")
            .map(({ id }) => id)
    }

    async removeFromBuilding(postIds: string[]): Promise<void> {
        this.#expectBuilding(
            await this.#bulk(
                this.#building,
                postIds.map((postId) => ({ action: "delete", postId })),
            ),
        )
    }

    async finishBuilding(): Promise<void> {
        await this.#expectOk(
            this.client.request("POST", `/${this.#building}/_refresh`),
        )
        const aliases = await this.#indexesByAlias()
        const built = aliases.get(this.#building)
        if (!built) throw new Error("The index being built is gone")
        const old = aliases.get(this.#live)
        await this.#expectOk(
            this.client.request("POST", "/_aliases", {
                body: {
                    actions: [
                        { add: { index: built, alias: this.#live } },
                        this.#noLongerBuilding(built),
                        ...(old ? [{ remove_index: { index: old } }] : []),
                    ],
                },
            }),
        )
    }

    /** Removes both indexes. */
    async drop(): Promise<void> {
        for (const index of (await this.#indexesByAlias()).values())
            await this.#remove(index)
    }

    #noLongerBuilding(index: string) {
        return {
            remove: { index, alias: this.#building, must_exist: true },
        }
    }

    async #remove(index: string | undefined): Promise<void> {
        if (index) await this.client.request("DELETE", `/${index}`)
    }

    #expectBuilding(outcomes: WriteOutcome[]): void {
        if (outcomes.includes("missing"))
            throw new Error("The index being built is gone")
    }

    async #expectOk(
        answer: Promise<{ status: number; body: unknown }>,
    ): Promise<void> {
        const { status, body } = await answer
        if (status !== 200)
            throw new Error(
                `Elasticsearch refused: ${status} ${errorType(body)}`,
            )
    }

    /** The index behind each of the two aliases that exists. */
    async #indexesByAlias(): Promise<Map<string, string>> {
        const { status, body } = await this.client.request(
            "GET",
            `/${this.name}-*/_alias`,
        )
        const found = new Map<string, string>()
        if (status !== 200) return found
        for (const [index, { aliases }] of Object.entries(
            body as Record<string, { aliases: Record<string, unknown> }>,
        ))
            for (const alias of [this.#live, this.#building])
                if (alias in aliases) found.set(alias, index)
        return found
    }

    /** Writes in requests of at most `MAX_BULK_BYTES`; one outcome per write. */
    async #bulk(alias: string, writes: Write[]): Promise<WriteOutcome[]> {
        const outcomes: WriteOutcome[] = []
        let lines: string[] = []
        let bytes = 0
        const send = async () => {
            if (lines.length > 0)
                outcomes.push(...(await this.#send(alias, lines)))
            lines = []
            bytes = 0
        }
        for (const write of writes) {
            const line = bulkLine(write)
            const size = Buffer.byteLength(line)
            if (bytes + size > MAX_BULK_BYTES) await send()
            lines.push(line)
            bytes += size
        }
        await send()
        return outcomes
    }

    async #send(alias: string, lines: string[]): Promise<WriteOutcome[]> {
        // `require_alias`: a write must never create an index by itself.
        const { status, body } = await this.client.request(
            "POST",
            `/${alias}/_bulk?require_alias=true`,
            { body: lines.join("") },
        )
        if (status === 200) {
            const { items } = body as { items: Record<string, BulkItem>[] }
            return items.map((item) => outcomeOf(Object.values(item)[0]!))
        }
        // One Post can make Elasticsearch refuse the whole request (an id over
        // 512 bytes does): halve it until that Post is alone.
        if (lines.length === 1) return ["refused"]
        const middle = Math.ceil(lines.length / 2)
        return [
            ...(await this.#send(alias, lines.slice(0, middle))),
            ...(await this.#send(alias, lines.slice(middle))),
        ]
    }
}

function bulkLine({ action, postId, revision, post }: Write): string {
    const operation = JSON.stringify({
        [action]: {
            _id: postId,
            ...(revision === undefined
                ? {}
                : { version: revision, version_type: "external_gte" }),
        },
    })
    return post
        ? `${operation}\n${JSON.stringify(postDocument(post))}\n`
        : `${operation}\n`
}

function outcomeOf({ status, error }: BulkItem): WriteOutcome {
    // 409: the index already has something newer. 404 without an error: the
    // copy to delete is not there.
    if (!error || status === 409) return "done"
    if (status === 404) return "missing"
    if (status >= 500 || status === 403 || status === 429)
        throw new SearchUnavailable(`Elasticsearch answered ${status}`)
    return "refused"
}
