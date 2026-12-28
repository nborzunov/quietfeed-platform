import { SearchUnavailable } from "../../domain/search/postSearchIndex.js"

export type ElasticsearchSettings = {
    url: string
    username?: string
    password?: string
}

export type ElasticsearchRequest = {
    /** Sent as JSON; a string is sent as it is, as newline-delimited JSON. */
    body?: unknown
    timeoutMs?: number
    /** Ends the request early. */
    signal?: AbortSignal
}

export type ElasticsearchAnswer = { status: number; body: unknown }

const DEFAULT_TIMEOUT_MS = 30_000
/** The node, not the request, is at fault: wrong password, not ready, overloaded. */
const NODE_STATUSES = new Set([401, 403, 408, 429])

/**
 * A few HTTP calls to Elasticsearch, each tried once. Its errors never hold the
 * request or the answer, which contain what a reader searched for.
 */
export class ElasticsearchClient {
    readonly #base: string
    readonly #authorization?: string

    constructor({ url, username, password }: ElasticsearchSettings) {
        this.#base = url.replace(/\/+$/, "")
        if (password)
            this.#authorization = `Basic ${Buffer.from(`${username ?? "elastic"}:${password}`).toString("base64")}`
    }

    /** The answer, whatever its status; throws `SearchUnavailable` when the node can't give one. */
    async request(
        method: "GET" | "HEAD" | "POST" | "PUT" | "DELETE",
        path: string,
        {
            body,
            timeoutMs = DEFAULT_TIMEOUT_MS,
            signal,
        }: ElasticsearchRequest = {},
    ): Promise<ElasticsearchAnswer> {
        let status: number
        let text: string
        try {
            const timeout = AbortSignal.timeout(timeoutMs)
            const response = await fetch(`${this.#base}${path}`, {
                method,
                signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
                headers: {
                    ...(this.#authorization
                        ? { authorization: this.#authorization }
                        : {}),
                    ...(body === undefined
                        ? {}
                        : {
                              "content-type":
                                  typeof body === "string"
                                      ? "application/x-ndjson"
                                      : "application/json",
                          }),
                },
                ...(body === undefined
                    ? {}
                    : {
                          body:
                              typeof body === "string"
                                  ? body
                                  : JSON.stringify(body),
                      }),
            })
            status = response.status
            text = await response.text()
        } catch (error) {
            throw new SearchUnavailable(
                error instanceof Error && error.name === "TimeoutError"
                    ? `no answer in ${timeoutMs} ms`
                    : "Elasticsearch can't be reached",
            )
        }
        if (status >= 500 || NODE_STATUSES.has(status))
            throw new SearchUnavailable(`Elasticsearch answered ${status}`)
        try {
            return { status, body: text ? JSON.parse(text) : undefined }
        } catch {
            throw new SearchUnavailable("the answer is not from Elasticsearch")
        }
    }
}

/** The kind of error in an Elasticsearch answer; its reason may quote the search. */
export function errorType(body: unknown): string {
    const error = (body as { error?: { type?: unknown } } | undefined)?.error
    return typeof error?.type === "string" ? error.type : "unknown"
}
