import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { BlueskyAccounts } from "../bluesky/blueskyAccounts.js"

/**
 * Every platform with its own adapter, asked in order; `fetchSource` is the
 * guarded Source transport. A link none of them handles is read as RSS.
 */
export function sourcePlatforms(fetchSource: typeof fetch): SourcePlatform[] {
    return [new BlueskyAccounts(fetchSource)]
}
