import type { Post } from "./post.js"

export interface PostRepository {
    countByLink(rssLink: string): Promise<number>
    listByLink(rssLink: string): Promise<Post[]>
    save(post: Post): Promise<void>
}