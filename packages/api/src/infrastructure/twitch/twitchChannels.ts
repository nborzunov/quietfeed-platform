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
    isTwitchHost,
    twitchChannelFromLink,
    twitchChannelLink,
    twitchNameFromLink,
} from "../../domain/sources/sourceLink.js"
import { listedPosts, mediaPost } from "../platforms/mediaPost.js"
import { webUrl } from "../platforms/postHtml.js"
import {
    readJson,
    readPageHtml,
    sharedAnswer,
    UnreadableAnswer,
} from "../platforms/readAnswer.js"
import { SiteClientId } from "../platforms/siteClientId.js"

const SITE = new URL("https://www.twitch.tv/")
const API = new URL("https://gql.twitch.tv/gql")
/** What a poll asks for: a page of Twitch's own site. */
const POLL_SIZE = 30
/**
 * The most one answer holds. Twitch gives the page after it only to a browser
 * that passed its bot check, so these are all the Older Posts there are.
 */
const LARGEST_PAGE = 100

const CHANNEL_BY_NAME = "query($login:String!){user(login:$login){id}}"
const BROADCASTS = `query($id:ID!,$first:Int!){user(id:$id){
    displayName profileImageURL(width:300)
    videos(first:$first,type:ARCHIVE,sort:TIME){edges{node{
        id title status publishedAt lengthSeconds previewThumbnailURL(width:640,height:360)
    }}}
}}`

type Broadcast = {
    id?: string
    title?: string | null
    status?: string
    publishedAt?: string
    lengthSeconds?: number
    previewThumbnailURL?: string
}
type Channel = {
    displayName?: string
    profileImageURL?: string
    videos?: { edges?: ({ node?: Broadcast | null } | null)[] } | null
}
type Answer<User> = { data?: { user?: User | null }; errors?: unknown[] }

/**
 * Twitch channels and their past broadcasts, through the API its own site
 * asks. That needs the public client id every page of the site carries, but
 * no key of ours.
 */
export class TwitchChannels implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this
    readonly #clientId = new SiteClientId(async () => {
        const page = await readPageHtml(this.fetchSource, SITE)
        return page.match(/\bclientId="(\w+)"/)?.[1]
    }, refusesClientId)

    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        return isTwitchHost(link.hostname) || this.owns(link.toString())
    }

    owns(rssLink: string): boolean {
        return twitchChannelFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        if (this.owns(link.toString())) return link.toString()
        const login = twitchNameFromLink(link)
        if (!login) throw new InvalidProfileLink()
        const channel = await this.#user<{ id: string }>(
            CHANNEL_BY_NAME,
            { login },
            ({ id }) => typeof id === "string",
        )
        if (!channel) throw new UnreadableProfile()
        return twitchChannelLink(channel.id)
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const id = twitchChannelFromLink(rssLink)
        if (!id) throw new InvalidProfileLink()
        const { channel, items } = await this.#broadcasts(id, POLL_SIZE)
        const { displayName } = channel
        const title = typeof displayName === "string" ? displayName.trim() : ""
        const imageUrl = webUrl(channel.profileImageURL)
        return {
            ...(title ? { title } : {}),
            kind: "video",
            ...(imageUrl ? { imageUrl } : {}),
            fetchedAt: new Date(),
            items,
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined) throw new InvalidOlderPostsCursor()
        const id = twitchChannelFromLink(rssLink)
        if (!id) return { items: [] }
        const { items } = await this.#broadcasts(
            id,
            LARGEST_PAGE,
            options.signal,
        )
        return { items }
    }

    async #broadcasts(
        id: string,
        first: number,
        signal?: AbortSignal,
    ): Promise<{ channel: Channel; items: FetchedFeedItem[] }> {
        const channel = await this.#user<Channel>(
            BROADCASTS,
            { id, first },
            ({ videos }) => Array.isArray(videos?.edges),
            signal,
        )
        if (!channel)
            throw new SourceUnavailable(
                "The channel is gone",
                undefined,
                true,
                404,
            )
        const edges = channel.videos?.edges ?? []
        return {
            channel,
            items: listedPosts(
                edges.filter((edge) => !unfinished(edge?.node)),
                (edge) => broadcastPost(edge?.node),
            ),
        }
    }

    /**
     * The user a query asks for; null when Twitch has none. Every Source asks
     * this address, and a missing user is an answer, so a failure is no
     * Source's.
     */
    #user<User>(
        query: string,
        variables: Record<string, unknown>,
        readable: (user: User) => boolean,
        signal?: AbortSignal,
    ): Promise<User | null> {
        return sharedAnswer(
            this.#clientId.use(async (clientId) => {
                const answer = await readJson<Answer<User>>(
                    this.fetchSource,
                    API,
                    signal,
                    {
                        body: { query, variables },
                        headers: { "client-id": clientId },
                    },
                )
                // An error leaves null where its data would be.
                if (answer?.errors || answer?.data?.user === undefined)
                    throw new UnreadableAnswer()
                const { user } = answer.data
                if (user && !readable(user)) throw new UnreadableAnswer()
                return user
            }),
        )
    }
}

/** Twitch calls a request with an unknown client id a bad one. */
function refusesClientId(error: unknown): boolean {
    return (
        error instanceof SourceUnavailable &&
        (error.status === 400 || error.status === 401)
    )
}

/** A broadcast still going on, which arrives once it has ended. */
function unfinished(broadcast: Broadcast | null | undefined): boolean {
    const status: unknown = broadcast?.status
    return typeof status === "string" && status !== "RECORDED"
}

/** Nothing for an entry that names no finished broadcast. */
function broadcastPost(
    broadcast: Broadcast | null | undefined,
): FetchedFeedItem[] {
    if (broadcast?.status !== "RECORDED") return []
    const { id, title, publishedAt, previewThumbnailURL: image } = broadcast
    if (typeof id !== "string" || !id) return []
    return mediaPost({
        id: `twitch:${id}`,
        title,
        link: `https://www.twitch.tv/videos/${id}`,
        publishedAt: publishedAt ? new Date(publishedAt) : undefined,
        // Twitch's stand-in until the picture is made; a later poll has it.
        length: broadcast.lengthSeconds,
        imageUrl: String(image).includes("/_404/") ? undefined : image,
    })
}
