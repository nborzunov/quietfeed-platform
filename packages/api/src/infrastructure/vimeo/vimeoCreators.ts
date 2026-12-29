import { DomUtils, parseDocument } from "htmlparser2"
import type {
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
    isVimeoHost,
    vimeoCreatorFromLink,
    vimeoCreatorLink,
    vimeoNameFromLink,
} from "../../domain/sources/sourceLink.js"
import { listedPosts, mediaPost } from "../platforms/mediaPost.js"
import {
    readJson,
    readPageHtml,
    UnreadableAnswer,
} from "../platforms/readAnswer.js"
import { vimeoTime } from "./vimeoTime.js"

const API = "https://vimeo.com/api/v2"
/** The API gives 3 pages of 20 videos; web pages of 12 have all of them. */
const LAST_API_PAGE = 3
const FIRST_WEB_PAGE = 6
const CURSOR = /^(?:api:[23]|web:[1-9]\d{0,4})$/

type Creator = {
    id?: number
    display_name?: string
    portrait_huge?: string
}
type Video = {
    id?: number
    title?: string
    description?: string
    url?: string
    upload_date?: string
    thumbnail_large?: string
    duration?: number
}

/**
 * Vimeo creators through Vimeo's public API without a key, and their public
 * web pages for videos older than it gives. Those have no descriptions.
 */
export class VimeoCreators implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this

    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        // A creator's or a channel's RSS feed stays one.
        return isVimeoHost(link.hostname) && !/\/rss\/?$/.test(link.pathname)
    }

    owns(rssLink: string): boolean {
        return vimeoCreatorFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        const name = vimeoNameFromLink(link)
        if (!name) throw new InvalidProfileLink()
        try {
            const creator = await this.#creator(name)
            return vimeoCreatorLink(String(creator.id))
        } catch (error) {
            if (error instanceof SourceUnavailable && error.removed)
                throw new UnreadableProfile()
            throw error
        }
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const id = vimeoCreatorFromLink(rssLink)
        if (!id) throw new InvalidProfileLink()
        const [creator, videos] = await Promise.all([
            this.#creator(`user${id}`),
            this.#apiPage(id, 1),
        ])
        const title = creator.display_name?.trim()
        return {
            ...(title ? { title } : {}),
            kind: "video",
            ...(creator.portrait_huge
                ? { imageUrl: creator.portrait_huge }
                : {}),
            fetchedAt: new Date(),
            items: videos.items,
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined && !CURSOR.test(cursor))
            throw new InvalidOlderPostsCursor()
        const id = vimeoCreatorFromLink(rssLink)
        if (!id) return { items: [] }
        const [kind, page] = (cursor ?? "api:1").split(":")
        return kind === "api"
            ? this.#apiPage(id, Number(page), options.signal)
            : this.#webPage(id, Number(page), options.signal)
    }

    async #creator(name: string): Promise<Creator> {
        const creator = await readJson<Creator>(
            this.fetchSource,
            new URL(`${API}/${name}/info.json`),
        )
        if (!creator?.id) throw new UnreadableAnswer()
        return creator
    }

    async #apiPage(
        id: string,
        page: number,
        signal?: AbortSignal,
    ): Promise<OlderPostsPage> {
        const url = new URL(`${API}/user${id}/videos.json`)
        url.searchParams.set("page", String(page))
        const videos = await readJson<Video[]>(this.fetchSource, url, signal)
        if (!Array.isArray(videos)) throw new UnreadableAnswer()
        if (videos.length === 0) return { items: [] }
        return {
            items: listedPosts(videos, videoPost),
            next:
                page < LAST_API_PAGE
                    ? `api:${page + 1}`
                    : `web:${FIRST_WEB_PAGE}`,
        }
    }

    async #webPage(
        id: string,
        page: number,
        signal?: AbortSignal,
    ): Promise<OlderPostsPage> {
        const url = new URL(
            `${vimeoCreatorLink(id)}/videos/page:${page}/sort:date`,
        )
        let html
        try {
            html = await readPageHtml(this.fetchSource, url, signal)
        } catch (error) {
            // Some companies have videos in the API but no such pages.
            if (error instanceof SourceUnavailable && error.removed)
                return { items: [] }
            throw error
        }
        const document = parseDocument(html)
        const clips = DomUtils.findAll(
            (element) => /^clip_\d+$/.test(element.attribs.id ?? ""),
            [document],
        )
        if (clips.length === 0) {
            // A changed page must not look like the end.
            if (!html.includes(`/videos/page:${page}/`))
                throw new UnreadableAnswer()
            return { items: [] }
        }
        return {
            items: listedPosts(clips, (clip) => {
                const [link] = DomUtils.getElementsByTagName("a", clip)
                const [time] = DomUtils.getElementsByTagName("time", clip)
                const [image] = DomUtils.getElementsByTagName("img", clip)
                const videoId = clip.attribs.id!.slice("clip_".length)
                return mediaPost({
                    id: `vimeo:${videoId}`,
                    title: link?.attribs.title,
                    link: `https://vimeo.com/${videoId}`,
                    publishedAt: time
                        ? new Date(time.attribs.datetime ?? "")
                        : undefined,
                    imageUrl: image?.attribs.src,
                })
            }),
            next: `web:${page + 1}`,
        }
    }
}

function videoPost(video: Video): FetchedFeedItem[] {
    if (!video?.id) return []
    return mediaPost({
        id: `vimeo:${video.id}`,
        title: video.title,
        link: video.url,
        publishedAt: vimeoTime(video.upload_date),
        description: video.description?.replace(/<br\s*\/?>\n?/g, "\n"),
        imageUrl: video.thumbnail_large,
        length: video.duration,
    })
}
