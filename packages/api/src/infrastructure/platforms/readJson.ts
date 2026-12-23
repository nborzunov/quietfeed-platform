import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"

/**
 * Reads JSON from a platform's API through the guarded Source transport,
 * which turns an HTTP failure into `SourceUnavailable` with its status and
 * retry time. A network failure or an unreadable answer becomes one too; an
 * abort from `signal` is rethrown as it is.
 */
export async function readJson<T>(
    fetchSource: typeof fetch,
    url: URL,
    signal?: AbortSignal,
): Promise<T> {
    signal?.throwIfAborted()
    try {
        const timeout = AbortSignal.timeout(15_000)
        const response = await fetchSource(url, {
            headers: { accept: "application/json" },
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
        return (await response.json()) as T
    } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof SourceUnavailable) throw error
        throw new SourceUnavailable(
            error instanceof SyntaxError
                ? "Provider sent an unreadable answer"
                : "Provider could not be reached",
        )
    }
}
