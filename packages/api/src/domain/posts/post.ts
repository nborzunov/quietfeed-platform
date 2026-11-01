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

    constructor(input: {
        id: string
        rssLink: string
        title: string
        link: string
        pubDate: string
        content: string
        contentSnippet: string
        summary: string
    }) {
        const id = input.id.trim()
        const rssLink = input.rssLink.trim()
        if (id.length === 0) throw new InvalidPost("Post id is required")
        if (rssLink.length === 0) throw new InvalidPost("Post rssLink is required")

        this.id = id
        this.rssLink = rssLink
        this.title = input.title
        this.link = input.link
        this.pubDate = input.pubDate
        this.content = input.content
        this.contentSnippet = input.contentSnippet
        this.summary = input.summary
    }
}