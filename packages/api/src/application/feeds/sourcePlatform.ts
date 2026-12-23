import type { FetchedFeed } from "./feedFetcher.js"
import type { OlderPostsReader } from "./olderPostsReader.js"

/**
 * One platform a Source can live on, beyond RSS, YouTube and Spotify. Adding
 * a platform means writing one of these, listing it in `sourcePlatforms`, and
 * describing its Source links in `PLATFORM_SOURCES` (`domain/sources`).
 * `latest` and `readPage` must give the same Post the same id.
 */
export interface SourcePlatform extends OlderPostsReader {
    /** Whether a pasted link is, or may be, this platform's to resolve. */
    handles(link: URL): boolean
    /**
     * Whether a stored Source link is one `resolve` gives. Other links of the
     * same site, such as its RSS feeds followed before, stay with RSS.
     */
    owns(rssLink: string): boolean
    /**
     * The one stored link of the Source a pasted link leads to; undefined
     * when the link turns out not to be this platform's. Throws
     * `InvalidProfileLink`, `UnreadableProfile` or `PrivateProfile`.
     */
    resolve(link: URL): Promise<string | undefined>
    /** Polls the Source's newest Posts. Throws `SourceUnavailable`. */
    latest(rssLink: string): Promise<FetchedFeed>
}

/** The platform that resolves a pasted link; undefined for an RSS link. */
export function platformOfLink(
    platforms: readonly SourcePlatform[],
    link: URL,
): SourcePlatform | undefined {
    return platforms.find((platform) => platform.handles(link))
}

/** The platform a stored Source is read from; undefined for any other. */
export function platformOfSource(
    platforms: readonly SourcePlatform[],
    rssLink: string,
): SourcePlatform | undefined {
    return platforms.find((platform) => platform.owns(rssLink))
}
