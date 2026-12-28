import { createHash } from "node:crypto"
import type { Post } from "../posts/post.js"

/**
 * The one earlier page a load compares its next pages with, to notice a
 * provider that goes round in a loop.
 */
export type PageCheckpoint = {
    /** The same for two pages that list the same Posts, in any order. */
    readonly fingerprint: string
    /** Pages with Posts read so far, since the load began or last failed. */
    readonly pages: number
}

/**
 * Compares a page, as the provider gave it, with the checkpoint and returns
 * the checkpoint for the next one. The checkpoint moves to pages 1, 2, 4, 8…
 * (Brent's cycle detection), so one stored page catches every loop, however
 * late it begins and however long it is, within about three times the pages
 * read when it first closes. An empty page has no Posts to repeat, so it is
 * passed over.
 */
export function checkPage(
    checkpoint: PageCheckpoint | undefined,
    posts: readonly Post[],
): { repeated: boolean; checkpoint: PageCheckpoint | undefined } {
    if (posts.length === 0) return { repeated: false, checkpoint }
    const fingerprint = pageFingerprint(posts)
    const pages = (checkpoint?.pages ?? 0) + 1
    return {
        repeated: checkpoint?.fingerprint === fingerprint,
        checkpoint: {
            fingerprint:
                checkpoint && !isPowerOfTwo(pages)
                    ? checkpoint.fingerprint
                    : fingerprint,
            pages,
        },
    }
}

function pageFingerprint(posts: readonly Post[]): string {
    const ids = [...new Set(posts.map((post) => post.id))].sort()
    return createHash("sha256").update(JSON.stringify(ids)).digest("base64url")
}

function isPowerOfTwo(count: number): boolean {
    return Number.isInteger(Math.log2(count))
}
