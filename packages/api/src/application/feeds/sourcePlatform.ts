import type { FetchedFeed } from "./feedFetcher.js"
import type { OlderPostsReader } from "./olderPostsReader.js"

/**
 * One platform a Source can live on, beyond RSS, YouTube and Spotify. Adding
 * a platform means writing one of these and listing it in `sourcePlatforms`.
 * `latest` and `readPage` must give the same Post the same id.
 */
export interface SourcePlatform extends OlderPostsReader {
    /** Whether a link, pasted or stored, is or may be this platform's. */
    handles(link: URL): boolean
    /**
     * The one stored link of the Source a pasted link leads to; undefined
     * when the link turns out not to be this platform's. Throws
     * `InvalidProfileLink`, `UnreadableProfile` or `PrivateProfile`.
     */
    resolve(link: URL): Promise<string | undefined>
    /** Polls the Source's newest Posts. Throws `SourceUnavailable`. */
    latest(rssLink: string): Promise<FetchedFeed>
}

/** The platform that handles `link`; undefined for any other link. */
export function platformFor(
    platforms: readonly SourcePlatform[],
    link: string,
): SourcePlatform | undefined {
    let url: URL
    try {
        url = new URL(link)
    } catch {
        return undefined
    }
    return platforms.find((platform) => platform.handles(url))
}
