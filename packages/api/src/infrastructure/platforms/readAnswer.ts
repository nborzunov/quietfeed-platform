import {
    type FailureFault,
    type FailureReason,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"

/** The provider answered, but not with what its platform sends. */
export class UnreadableAnswer extends SourceUnavailable {
    constructor() {
        super("Provider sent an unreadable answer")
    }
    override get failureReason(): FailureReason {
        return "unreadable"
    }
}

/** An address every Source of a platform needs failed: no Source is to blame. */
class PlatformUnavailable extends SourceUnavailable {
    readonly #reason: FailureReason
    constructor(cause: SourceUnavailable) {
        super(cause.message, cause.retryAt, false, cause.status)
        this.#reason = cause.failureReason
    }
    override get failureReason(): FailureReason {
        return this.#reason
    }
    override get fault(): FailureFault {
        return "ours"
    }
}

/**
 * The answer of an address all Sources of a platform share. That it is gone,
 * refuses us or has changed says nothing about the Source being read.
 */
export async function sharedAnswer<T>(answer: Promise<T>): Promise<T> {
    try {
        return await answer
    } catch (error) {
        const answered =
            error instanceof UnreadableAnswer ||
            (error instanceof SourceUnavailable && error.status !== undefined)
        if (!answered) throw error
        throw new PlatformUnavailable(error)
    }
}

/**
 * Reads one answer of a platform through the guarded Source transport, which
 * turns an HTTP failure into `SourceUnavailable` with its status and retry
 * time. A network failure becomes one too; an abort from `signal` is
 * rethrown as it is.
 */
async function readAnswer<T>(
    fetchSource: typeof fetch,
    url: URL,
    accept: string,
    read: (response: Response) => Promise<T>,
    signal?: AbortSignal,
    post?: JsonPost,
): Promise<T> {
    signal?.throwIfAborted()
    try {
        const timeout = AbortSignal.timeout(15_000)
        const response = await fetchSource(url, {
            ...(post
                ? { method: "POST", body: JSON.stringify(post.body) }
                : {}),
            headers: {
                accept,
                ...(post
                    ? { "content-type": "application/json", ...post.headers }
                    : {}),
            },
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
        return await read(response)
    } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof SourceUnavailable) throw error
        if (error instanceof SyntaxError) throw new UnreadableAnswer()
        throw new SourceUnavailable("Provider could not be reached")
    }
}

/** A question sent to an API that takes it as JSON rather than in the address. */
type JsonPost = { body: unknown; headers?: Record<string, string> }

/** An answer of a platform's API; to `post` when given. */
export function readJson<T>(
    fetchSource: typeof fetch,
    url: URL,
    signal?: AbortSignal,
    post?: JsonPost,
): Promise<T> {
    return readAnswer(
        fetchSource,
        url,
        "application/json",
        async (response) => (await response.json()) as T,
        signal,
        post,
    )
}

/** A platform's web page. */
export function readPageHtml(
    fetchSource: typeof fetch,
    url: URL,
    signal?: AbortSignal,
): Promise<string> {
    return readAnswer(
        fetchSource,
        url,
        "text/html",
        (response) => response.text(),
        signal,
    )
}
