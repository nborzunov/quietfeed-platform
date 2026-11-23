export class InvalidPost extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class Post {
    readonly id: string
    readonly rssLink: string
    readonly title: string
    readonly link: string
    readonly pubDate: string
    readonly content: string
    readonly contentSnippet: string
    readonly summary: string
    readonly imageUrl?: string
    /** When a crawl first stored this Post; unknown for Posts stored before tracking began. */
    readonly discoveredAt?: Date

    constructor(input: {
        id: string
        rssLink: string
        title: string
        link: string
        pubDate: string
        content: string
        contentSnippet: string
        summary: string
        imageUrl?: string
        discoveredAt?: Date
    }) {
        const id = input.id.trim()
        const rssLink = input.rssLink.trim()
        if (id.length === 0) throw new InvalidPost("Post id is required")
        if (rssLink.length === 0)
            throw new InvalidPost("Post rssLink is required")

        this.id = id
        this.rssLink = rssLink
        this.title = input.title
        this.link = input.link
        this.pubDate = input.pubDate
        this.content = input.content
        this.contentSnippet = input.contentSnippet
        this.summary = input.summary
        if (input.imageUrl) this.imageUrl = input.imageUrl
        if (input.discoveredAt) this.discoveredAt = input.discoveredAt
    }
}

export function newestFirst<T extends { id: string; pubDate: string }>(
    items: readonly T[],
): T[] {
    return [...items].sort((left, right) => {
        const leftTime = Date.parse(left.pubDate)
        const rightTime = Date.parse(right.pubDate)
        const leftKnown = !Number.isNaN(leftTime)
        const rightKnown = !Number.isNaN(rightTime)
        if (leftKnown && rightKnown && leftTime !== rightTime)
            return rightTime - leftTime
        if (leftKnown !== rightKnown) return leftKnown ? -1 : 1
        if (left.id < right.id) return -1
        if (left.id > right.id) return 1
        return 0
    })
}
