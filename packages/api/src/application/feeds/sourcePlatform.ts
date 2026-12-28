import type { FeedFetchOptions, FetchedFeed } from "./feedFetcher.js"
import type { OlderPostsReader } from "./olderPostsReader.js"

/** Why a platform loads no Older Posts: what to configure, for the log. */
export type MissingKey = { missingKey: string }

/**
 * How one site's pasted links lead to Sources. A site whose Sources are plain
 * RSS feeds needs only this, listed in `platformLinks`.
 */
export interface PlatformLinks {
    /** Whether a pasted link is, or may be, this platform's to resolve. */
    handles(link: URL): boolean
    /**
     * The one stored link of the Source a pasted link leads to; undefined
     * when the link turns out not to be this platform's. Throws the domain
     * error that says why the link cannot be followed.
     */
    resolve(link: URL): Promise<string | undefined>
}

/**
 * One platform a Source can live on, beyond RSS. Adding a platform means
 * naming it in `PlatformName` (`domain/sources`), writing one of these and
 * listing it in `sourcePlatforms`, and describing its Sources, their feed
 * included, in `PLATFORM_SOURCES`; the type check asks for each. `latest` and `olderPosts` must give the same Post the same id.
 */
export interface SourcePlatform extends PlatformLinks {
    /** Pages the Source's Older Posts. */
    readonly olderPosts: OlderPostsReader | MissingKey
    /**
     * Whether a stored Source link is one `resolve` gives. Other links of the
     * same site, such as its RSS feeds followed before, stay with RSS.
     */
    owns(rssLink: string): boolean
    /** Polls the Source's newest Posts. Throws `SourceUnavailable`. */
    latest(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed>
}

/** The platform that resolves a pasted link; undefined for an RSS link. */
export function platformOfLink(
    platforms: readonly PlatformLinks[],
    link: URL,
): PlatformLinks | undefined {
    return platforms.find((platform) => platform.handles(link))
}

/** The platform a stored Source is read from; undefined for any other. */
export function platformOfSource(
    platforms: readonly SourcePlatform[],
    rssLink: string,
): SourcePlatform | undefined {
    return platforms.find((platform) => platform.owns(rssLink))
}
