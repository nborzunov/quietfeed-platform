import { DomUtils, parseDocument } from "htmlparser2"
import type {
    FeedFetchOptions,
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    bandcampNameFromLink,
    bandcampSiteFromLink,
    bandcampSiteLink,
    isBandcampHost,
} from "../../domain/sources/sourceLink.js"
import { listedPosts, mediaPost } from "../platforms/mediaPost.js"
import {
    readJson,
    readPageHtml,
    sharedAnswer,
    UnreadableAnswer,
} from "../platforms/readAnswer.js"

const DETAILS = "https://bandcamp.com/api/mobile/24/band_details"
const PAGE_SIZE = 50

type Release = {
    item_id?: number
    item_type?: string
    title?: string
    artist_name?: string | null
    band_name?: string
    art_id?: number | null
    release_date?: string | null
}
type Details = {
    name?: string
    bio_image_id?: number | null
    discography?: Release[]
}

/**
 * Bandcamp artists and labels. Their page of releases gives each release's
 * address but no dates; the list Bandcamp's own app reads has every release
 * with its date in one answer, but no addresses.
 */
export class BandcampSites implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this

    constructor(
        private readonly fetchSource: typeof fetch,
        private readonly now: () => number = Date.now,
    ) {}

    handles(link: URL): boolean {
        return isBandcampHost(link.hostname)
    }

    owns(rssLink: string): boolean {
        return bandcampSiteFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        const name = bandcampNameFromLink(link)
        if (!name) throw new InvalidProfileLink()
        const rssLink = bandcampSiteLink(name)
        try {
            sitePage(await readPageHtml(this.fetchSource, new URL(rssLink)))
        } catch (error) {
            if (error instanceof SourceUnavailable && error.removed)
                throw new UnreadableProfile()
            throw error
        }
        return rssLink
    }

    async latest(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        if (!this.owns(rssLink)) throw new InvalidProfileLink()
        const { details, items } = await this.#releases(rssLink)
        const title = details.name?.trim()
        const imageUrl = details.bio_image_id
            ? picture(`${details.bio_image_id}`.padStart(10, "0"))
            : undefined
        return {
            ...(title ? { title } : {}),
            kind: "podcast",
            ...(imageUrl ? { imageUrl } : {}),
            fetchedAt: new Date(this.now()),
            items: options?.wholeHistory ? items : items.slice(0, PAGE_SIZE),
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined && !/^[1-9]\d{0,5}$/.test(cursor))
            throw new InvalidOlderPostsCursor()
        if (!this.owns(rssLink)) return { items: [] }
        const { items } = await this.#releases(rssLink, options.signal)
        const start = Number(cursor ?? 0)
        const end = start + PAGE_SIZE
        return {
            items: items.slice(start, end),
            ...(end < items.length ? { next: String(end) } : {}),
        }
    }

    async #details(
        url: URL,
        signal?: AbortSignal,
    ): Promise<Details & { discography: Release[] }> {
        const details = await readJson<Details>(this.fetchSource, url, signal)
        const discography = details?.discography
        if (!Array.isArray(discography)) throw new UnreadableAnswer()
        return { ...details, discography }
    }

    /** Every release that is out, newest first. */
    async #releases(
        rssLink: string,
        signal?: AbortSignal,
    ): Promise<{ details: Details; items: FetchedFeedItem[] }> {
        const site = sitePage(
            await readPageHtml(this.fetchSource, new URL(rssLink), signal),
        )
        const url = new URL(DETAILS)
        url.searchParams.set("band_id", site.bandId)
        const details = await sharedAnswer(this.#details(url, signal))
        const siteName = bandcampSiteFromLink(rssLink)!
        // A release can be announced before its date is known.
        const dated = details.discography.filter(
            (release) => release?.release_date !== null,
        )
        const items = listedPosts(dated, (release) =>
            releasePost(
                release,
                siteName,
                details.name,
                // A site with one release shows it in place of the list.
                new URL(site.links.get(releaseKey(release)) ?? "", rssLink),
            ),
        )
            // An announced release arrives on the day it comes out.
            .filter((item) => Date.parse(item.pubDate) <= this.now())
            .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))
        return { details, items }
    }
}

type SitePage = {
    bandId: string
    /** Each release's address, by `releaseKey`; some start at the site. */
    links: Map<string, string>
}

function sitePage(html: string): SitePage {
    const document = parseDocument(html)
    const withData = (name: string) =>
        DomUtils.findAll((element) => name in element.attribs, [document])
    const json = (name: string): unknown => {
        const value = withData(name)[0]?.attribs[name]
        return value === undefined ? undefined : JSON.parse(value)
    }
    try {
        const band = json("data-band") as { id?: number } | undefined
        if (!band?.id) throw new UnreadableAnswer()
        const links = new Map<string, string>()
        // The page holds the first releases as elements, the others as data.
        for (const element of withData("data-item-id")) {
            const href = DomUtils.getElementsByTagName("a", element)[0]?.attribs
                .href
            if (href) links.set(element.attribs["data-item-id"]!, href)
        }
        const others = json("data-client-items") as
            { id?: number; type?: string; page_url?: string }[] | undefined
        for (const { id, type, page_url } of others ?? [])
            if (page_url) links.set(`${type}-${id}`, page_url)
        return { bandId: String(band.id), links }
    } catch {
        throw new UnreadableAnswer()
    }
}

const releaseKey = (release: Release) =>
    `${release.item_type}-${release.item_id}`

function releasePost(
    release: Release,
    siteName: string,
    siteTitle: string | undefined,
    link: URL,
): FetchedFeedItem[] {
    const { item_id: id, item_type: type } = release
    if (!id || (type !== "album" && type !== "track")) return []
    link.search = ""
    const artist = release.artist_name || release.band_name
    return mediaPost({
        // With the site: a label and its artist both list the release.
        id: `bandcamp:${siteName}/${type}/${id}`,
        title: release.title,
        link: link.toString(),
        publishedAt: release.release_date
            ? new Date(release.release_date)
            : undefined,
        // A label's releases name their artist; an artist's own need not.
        description: artist === siteTitle ? undefined : artist,
        imageUrl: release.art_id
            ? picture(`a${String(release.art_id).padStart(10, "0")}`)
            : undefined,
    })
}

const picture = (name: string) => `https://f4.bcbits.com/img/${name}_10.jpg`
