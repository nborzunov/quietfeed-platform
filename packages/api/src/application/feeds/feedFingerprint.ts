import { createHash } from "node:crypto"
import type { FetchedFeed } from "./feedFetcher.js"

/** The same for two polls of a Source that gave the same Posts and details. */
export function feedFingerprint(feed: FetchedFeed): string {
    const { title, kind, imageUrl, items, withdrawn } = feed
    return createHash("sha256")
        .update(JSON.stringify([title, kind, imageUrl, items, withdrawn]))
        .digest("base64url")
}
