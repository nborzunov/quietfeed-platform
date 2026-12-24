import {
    SourceUnavailable,
    type FailureFault,
} from "../../domain/sources/refreshPolicy.js"

/** The response with its body read, so a connection that breaks shows here. */
export async function complete(response: Response): Promise<Response> {
    if (!response.body) return response
    const { status, statusText, headers } = response
    const whole = new Response(await response.arrayBuffer(), {
        status,
        statusText,
        headers,
    })
    // Readers tell a redirect by the address, which a new Response lacks.
    Object.defineProperty(whole, "url", { value: response.url })
    return whole
}

/**
 * Runs one poll of a Source's pages and says whose fault a failure is.
 * `read` makes its requests through the fetch it is given. A refusal is
 * thrown as the transport reported it; the platform's own `Unreadable` error
 * keeps its type; anything else is an unreadable feed.
 */
export async function readSource<T>(
    fetchSource: typeof fetch,
    read: (fetchSource: typeof fetch) => Promise<T>,
    Unreadable?: new (fault: FailureFault) => Error,
): Promise<T> {
    let failure: SourceUnavailable | undefined
    /** A request ended without an answer from the provider. */
    let unanswered = false
    const watched: typeof fetch = async (...args) => {
        try {
            return await complete(await fetchSource(...args))
        } catch (error) {
            if (error instanceof SourceUnavailable) failure = error
            else unanswered = true
            throw error
        }
    }
    try {
        return await read(watched)
    } catch (error) {
        if (failure || error instanceof SourceUnavailable)
            throw failure ?? error
        // Every request was answered, so what came back was unreadable.
        const fault = unanswered ? "unclear" : "source"
        if (Unreadable && error instanceof Unreadable)
            throw new Unreadable(fault)
        throw Object.assign(new Error("Unreadable feed", { cause: error }), {
            fault,
        })
    }
}
