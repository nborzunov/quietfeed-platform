/** Test support: replays recorded answers of a site by address. */
import { readFileSync } from "node:fs"
import { createSourceFetch } from "../../infrastructure/rss/sourceTransport.js"

export type Answer =
    string | { status: number; body?: string; headers?: Record<string, string> }

/** A recorded answer, such as `vimeo/info.json`. */
export function recorded(path: string): string {
    const [platform, name] = path.split("/")
    return readFileSync(
        new URL(
            `../../infrastructure/${platform}/responses/${name}`,
            import.meta.url,
        ),
        "utf8",
    )
}

/**
 * The guarded Source transport over `answer`; an address without one is
 * missing. Records every address asked for. `answer` also gets the request, for
 * a site that is asked in its body.
 */
export function siteSources(
    answer: (address: URL, request?: RequestInit) => Answer | undefined,
) {
    const calls: string[] = []
    const fetchSource = createSourceFetch({
        resolveHost: async () => ["8.8.8.8"],
        fetchPage: async (input, init) => {
            const address = String(input instanceof Request ? input.url : input)
            calls.push(address)
            const found = answer(new URL(address), init) ?? { status: 404 }
            return typeof found === "string"
                ? new Response(found)
                : new Response(found.body, found)
        },
    })
    return Object.assign(fetchSource, { calls })
}

type Page = { items: { id: string }[]; next?: string }

/** Every page of a Source's older Posts, as the ids on each. */
export async function olderPages(
    readPage: (cursor: string | undefined) => Promise<Page>,
): Promise<string[][]> {
    const pages: string[][] = []
    let next: string | undefined
    do {
        const page: Page = await readPage(next)
        pages.push(page.items.map((item) => item.id))
        next = page.next
        if (pages.length > 20) throw new Error("The pages never end")
    } while (next)
    return pages
}
