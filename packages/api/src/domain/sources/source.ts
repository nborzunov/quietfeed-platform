import {
    type FailureFault,
    RefreshPolicy,
    type RefreshState,
} from "./refreshPolicy.js"
export const FRESH_FOR_MS = 15 * 60 * 1000

export class InvalidSource extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class InvalidRawRssLink extends Error {
    constructor() {
        super("Enter a public http or https feed link")
    }
}

/** The link opens a web page whose site has no feed we can find. */
export class NoFeedFound extends Error {
    constructor() {
        super("No feed was found on this page")
    }
}

export class MissingSource extends Error {
    readonly rssLink: string
    readonly userId: string

    constructor(rssLink: string, userId: string) {
        super("This feed could not be loaded")
        this.rssLink = rssLink
        this.userId = userId
    }
}

export class SourceNotLoaded extends Error {
    readonly rssLink: string

    constructor(rssLink: string) {
        super("Preview this feed before subscribing")
        this.rssLink = rssLink
    }
}

export class InvalidYouTubeChannel extends Error {
    constructor() {
        super("Paste a YouTube channel link")
    }
}

/** A list only its owner sees, or one YouTube makes for each viewer. */
export class InvalidYouTubePlaylist extends Error {
    constructor() {
        super("Paste a public YouTube playlist link")
    }
}

export class UnreadableYouTubeChannel extends Error {
    constructor(readonly fault?: FailureFault) {
        super("This YouTube channel could not be read")
    }
}

export class InvalidSpotifyShow extends Error {
    constructor() {
        super("Paste a Spotify show link")
    }
}

export class UnreadableSpotifyShow extends Error {
    constructor(readonly fault?: FailureFault) {
        super("This Spotify show could not be read")
    }
}

/** A platform's link that leads to something other than an account or channel. */
export class InvalidProfileLink extends Error {
    constructor() {
        super("Paste a link to a profile or channel page")
    }
}

export class UnreadableProfile extends Error {
    readonly fault: FailureFault = "source"
    constructor() {
        super("This account could not be read")
    }
}

/** The account does not show its Posts to people who are not signed in there. */
export class PrivateProfile extends Error {
    readonly fault: FailureFault = "source"
    constructor() {
        super("This account or channel does not show its posts in public")
    }
}

/** Apple Podcasts lists no such show. */
export class UnknownPodcast extends Error {
    constructor() {
        super("Apple Podcasts has no such show")
    }
}

/** A show that plays only in Apple Podcasts, such as a paid one. */
export class PodcastWithoutFeed extends Error {
    constructor() {
        super("This show has no public feed")
    }
}

const RESET_SPREAD_MS = 60 * 60 * 1000

/** A place below `size` that is always the same for one text (FNV-1a). */
function spread(text: string, size: number): number {
    let hash = 0x811c9dc5
    for (let index = 0; index < text.length; index += 1)
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
    return (hash >>> 0) % size
}

export type SourceKind = "video" | "podcast" | "posts"

export class Source {
    readonly rssLink: string
    readonly title?: string
    readonly kind?: SourceKind
    readonly imageUrl?: string
    readonly refresh: RefreshPolicy
    readonly lastFetchAt: Date

    constructor(input: {
        rssLink: string
        title?: string
        kind?: SourceKind
        imageUrl?: string
        lastFetchAt: Date
        refreshState?: RefreshState
    }) {
        const rssLink = input.rssLink.trim()
        if (rssLink.length === 0)
            throw new InvalidSource("Rss link is required")
        if (Number.isNaN(input.lastFetchAt.getTime()))
            throw new InvalidSource("lastFetchAt is required")
        if (
            input.kind !== undefined &&
            input.kind !== "video" &&
            input.kind !== "podcast" &&
            input.kind !== "posts"
        ) {
            throw new InvalidSource("Kind is invalid")
        }

        this.refresh = new RefreshPolicy(input.refreshState)
        this.rssLink = rssLink
        this.title = input.title
        this.kind = input.kind
        this.imageUrl = input.imageUrl
        this.lastFetchAt = input.lastFetchAt
    }

    recordFetch(input: {
        title?: string
        fetchedAt: Date
        kind?: SourceKind
        imageUrl?: string | null
    }): Source {
        return new Source({
            refreshState: this.refresh.state,
            rssLink: this.rssLink,
            title: input.title ?? this.title,
            // A podcast stays one: a single odd answer must not flip it.
            kind:
                this.kind === "podcast" ? this.kind : (input.kind ?? this.kind),
            imageUrl:
                input.imageUrl === undefined
                    ? this.imageUrl
                    : (input.imageUrl ?? undefined),
            lastFetchAt: input.fetchedAt,
        })
    }

    canSubscribe(): boolean {
        return this.lastFetchAt.getTime() > 0 && !this.refresh.state.removed
    }

    /**
     * When the app checks it next on its own; undefined once unreachable. The
     * daily reset wakes Sources spread over an hour, not all at once.
     */
    get nextCheckAt(): Date | undefined {
        const at = this.refresh.nextCheckAt(
            spread(this.rssLink, RESET_SPREAD_MS),
        )
        return at === undefined ? undefined : new Date(at)
    }

    isStale(now: Date): boolean {
        return now.getTime() - this.lastFetchAt.getTime() >= FRESH_FOR_MS
    }
}
