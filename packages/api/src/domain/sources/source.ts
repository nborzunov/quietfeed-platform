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

export class Source {
    readonly rssLink: string
    readonly title?: string
    readonly lastFetchAt: Date

    constructor(input: { rssLink: string; title?: string; lastFetchAt: Date }) {
        const rssLink = input.rssLink.trim()
        if (rssLink.length === 0) throw new InvalidSource("Rss link is required")
        if (Number.isNaN(input.lastFetchAt.getTime())) throw new InvalidSource("lastFetchAt is required")

        this.rssLink = rssLink
        this.title = input.title
        this.lastFetchAt = input.lastFetchAt
    }

    recordFetch(input: { title?: string; fetchedAt: Date }): Source {
        return new Source({
            rssLink: this.rssLink,
            title: input.title ?? this.title,
            lastFetchAt: input.fetchedAt,
        })
    }

    isStale(now: Date): boolean {
        return now.getTime() - this.lastFetchAt.getTime() >= FRESH_FOR_MS
    }
}