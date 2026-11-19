import type { Post } from "./post.js"

export interface PostRepository {
    latestPublicationByLinks(rssLinks: string[]): Promise<Map<string, string>>
    countByLinks(rssLinks: string[]): Promise<Map<string, number>>
    listByLink(rssLink: string): Promise<Post[]>
    listByIds(ids: string[]): Promise<Post[]>
    saveAll(posts: Post[]): Promise<void>
}
