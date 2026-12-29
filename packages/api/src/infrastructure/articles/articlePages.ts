import { Worker } from "node:worker_threads"
import type { ReadArticle } from "../../application/posts/fullArticle.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { readArticle } from "../rss/rssFeed.js"

/** The largest page read, unpacked; articles are well under a megabyte. */
export const MAX_PAGE_BYTES = 5 * 1024 * 1024
/** The time one page has to answer. */
const ANSWER_MS = 15_000
/** The time finding the article in it may take. */
const EXTRACT_MS = 5_000

type Extracted = { title: string; content: string } | undefined

// From source (`tsx`, tests) the worker is TypeScript, which Node runs itself.
const worker = new URL(
    import.meta.url.endsWith(".ts") ? "extractWorker.ts" : "extractWorker.js",
    import.meta.url,
)

/** Undefined too when the page is more than the parser can take. */
function extract(html: string, address: string): Promise<Extracted> {
    return new Promise((resolve) => {
        const thread = new Worker(worker, {
            workerData: { html, address },
            resourceLimits: { maxOldGenerationSizeMb: 256 },
        })
        const end = (article: Extracted) => {
            clearTimeout(timer)
            resolve(article)
            void thread.terminate()
        }
        const timer = setTimeout(end, EXTRACT_MS, undefined)
        thread.once("message", end)
        thread.once("error", () => end(undefined))
        thread.once("exit", () => end(undefined))
    })
}

/** The page's text in its own character set, from its header or its `<meta>`. */
async function textOf(response: Response): Promise<string> {
    const bytes = new Uint8Array(await response.arrayBuffer())
    const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2048))
    const named =
        /charset\s*=\s*["']?([\w-]+)/i.exec(
            response.headers.get("content-type") ?? "",
        ) ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)
    try {
        return new TextDecoder(named?.[1]).decode(bytes)
    } catch {
        return new TextDecoder().decode(bytes)
    }
}

/** Reads articles through the guarded Source transport, limited to `MAX_PAGE_BYTES`. */
export function articlePages(fetchPage: typeof fetch): ReadArticle {
    return async (link, signal) => {
        let html: string
        let address: string
        try {
            const response = await fetchPage(link, {
                headers: { accept: "text/html, application/xhtml+xml" },
                signal: AbortSignal.any([
                    signal,
                    AbortSignal.timeout(ANSWER_MS),
                ]),
            })
            const type = response.headers.get("content-type")
            if (type && !/html/i.test(type)) {
                await response.body?.cancel()
                return undefined
            }
            address = response.url || link
            html = await textOf(response)
        } catch (error) {
            signal.throwIfAborted()
            if (error instanceof SourceUnavailable) throw error
            throw new SourceUnavailable("Page could not be reached")
        }
        const article = await extract(html, address)
        return (
            article && {
                title: article.title,
                // The same cleaning a feed's article gets.
                content: readArticle(article.content).content,
            }
        )
    }
}
