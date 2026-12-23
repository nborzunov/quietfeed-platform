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
            kind: input.kind ?? this.kind,
            imageUrl:
                input.imageUrl === undefined
                    ? this.imageUrl
                    : (input.imageUrl ?? undefined),
            lastFetchAt: input.fetchedAt,
        })
    }

    /** Every Post up to here was polled; undefined before the first poll. */
    get polledUntil(): Date | undefined {
        const { polledUntil } = this.refresh.state
        if (polledUntil !== undefined) return new Date(polledUntil)
        // Stored before polls kept track of it.
        return this.lastFetchAt.getTime() > 0 ? this.lastFetchAt : undefined
    }

    canSubscribe(): boolean {
        return this.lastFetchAt.getTime() > 0 && !this.refresh.state.removed
    }

    isStale(now: Date): boolean {
        return now.getTime() - this.lastFetchAt.getTime() >= FRESH_FOR_MS
    }
}
