import { AsyncLocalStorage } from "node:async_hooks"
import type { Validator } from "../../application/feeds/feedFetcher.js"

/** What one poll of a Source asked for, and got. */
class Poll {
    readonly known: ReadonlyMap<string, Validator>
    /** Addresses that answered 304. */
    readonly unchanged = new Set<string>()
    /** Whole answers, served again if the poll has to be read twice. */
    readonly answers = new Map<string, Response>()
    readonly running = new Set<Promise<unknown>>()
    /** Something was asked by POST after a page: the page alone says too little. */
    asksOnwards = false
    /** On the second reading, which needs every answer whole. */
    whole = false

    constructor(known: readonly Validator[]) {
        this.known = new Map(known.map((entry) => [entry.url, entry]))
    }

    /** Nothing changed: everything asked for says so. */
    get nothingNew(): boolean {
        return (
            this.answers.size === 0 &&
            this.known.size > 0 &&
            [...this.known.keys()].every((url) => this.unchanged.has(url))
        )
    }

    /**
     * What to ask with next time. None unless every answer can be asked for
     * that way: one that cannot would make each poll read the others twice.
     */
    get validators(): Validator[] {
        if (this.asksOnwards) return []
        const all = [...this.answers].map(([url, { headers }]) => ({
            url,
            etag: headers.get("etag") ?? undefined,
            lastModified: headers.get("last-modified") ?? undefined,
        }))
        return all.every((entry) => entry.etag || entry.lastModified) ? all : []
    }
}

const polls = new AsyncLocalStorage<Poll>()

/** The response with its body read; every `copy` of it can be read. */
async function complete(response: Response): Promise<Response> {
    const { status, statusText, headers, url } = response
    const whole = new Response(await response.arrayBuffer(), {
        status,
        statusText,
        headers,
    })
    // Readers tell a redirect by the address, which a new Response lacks.
    Object.defineProperty(whole, "url", { value: url })
    return whole
}

function copy(whole: Response): Response {
    const response = whole.clone()
    Object.defineProperty(response, "url", { value: whole.url })
    return response
}

/**
 * A fetch that, inside `readIfChanged`, asks each address only for what
 * changed since the validators it knows. It goes under the Source transport,
 * so each redirect is asked with its own.
 */
export function onlyIfChanged(fetchPage: typeof fetch = fetch): typeof fetch {
    return async (input, init) => {
        const poll = polls.getStore()
        const asks = (init?.method ?? "GET") === "GET"
        if (poll && !asks && poll.answers.size + poll.unchanged.size > 0)
            poll.asksOnwards = true
        if (!poll || !asks || input instanceof Request)
            return fetchPage(input, init)
        const url = String(input)
        const answered = poll.answers.get(url)
        if (answered) return copy(answered)

        const known = poll.whole ? undefined : poll.known.get(url)
        const headers = new Headers(init?.headers)
        if (known?.etag) headers.set("if-none-match", known.etag)
        if (known?.lastModified)
            headers.set("if-modified-since", known.lastModified)
        const asked = (async () => {
            const response = await fetchPage(input, { ...init, headers })
            if (response.status === 304 && known) poll.unchanged.add(url)
            if (response.status !== 200) return response
            const whole = await complete(response)
            poll.answers.set(url, whole)
            return copy(whole)
        })()
        poll.running.add(asked)
        return asked
    }
}

/**
 * Reads a Source, or finds that nothing changed since `known`: then `value`
 * is left out. When only some of its addresses changed, `read` runs again
 * with the whole answers of all.
 */
export async function readIfChanged<T>(
    known: readonly Validator[],
    read: () => Promise<T>,
): Promise<{ value?: T; validators: Validator[] }> {
    const poll = new Poll(known)
    return polls.run(poll, async () => {
        // An address that did not change has no body, so `read` may fail or
        // leave its part out; either way the result is not used.
        const first = await Promise.allSettled([read()])
        if (poll.unchanged.size > 0) {
            await Promise.allSettled(poll.running)
            if (poll.nothingNew) return { validators: [...known] }
            poll.whole = true
            const value = await read()
            return { value, validators: poll.validators }
        }
        const [result] = first
        if (result.status === "rejected") throw result.reason
        return { value: result.value, validators: poll.validators }
    })
}
