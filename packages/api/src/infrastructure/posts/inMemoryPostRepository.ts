import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"

export class InMemoryPostRepository implements PostRepository {
    private posts = new Map<string, Post>()

    async countByLink(rssLink: string): Promise<number> {
        return [...this.posts.values()].filter((post) => post.rssLink === rssLink).length
    }

    async listByLink(rssLink: string): Promise<Post[]> {
        return [...this.posts.values()].filter((post) => post.rssLink === rssLink)
    }

    async create(post: Post): Promise<void> {
        if (this.posts.has(post.id)) return
        this.posts.set(post.id, post)
    }

    async update(post: Post): Promise<void> {
        if (!this.posts.has(post.id)) {
            throw new Error("Cannot update a post that has not been created")
        }
        this.posts.set(post.id, post)
    }
}