import type { Post } from "./post.js"

export interface PostRepository {
    countByLink(rssLink: string): Promise<number>
    listByLink(rssLink: string): Promise<Post[]>
    create(post: Post): Promise<void>
    update(post: Post): Promise<void>
}