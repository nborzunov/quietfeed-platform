import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export class InMemoryUserPostRepository implements UserPostRepository {
    private userPosts = new Map<string, UserPost>()

    private key(userId: string, postId: string) {
        return `${userId}\0${postId}`
    }

    async find(userId: string, postId: string): Promise<UserPost | null> {
        return this.userPosts.get(this.key(userId, postId)) ?? null
    }

    async listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]> {
        return [...this.userPosts.values()].filter((userPost) =>
            userPost.userId === userId && userPost.rssLink === rssLink
        )
    }

    async create(userPost: UserPost): Promise<void> {
        this.userPosts.set(this.key(userPost.userId, userPost.postId), userPost)
    }

    async update(userPost: UserPost): Promise<void> {
        const key = this.key(userPost.userId, userPost.postId)
        if (!this.userPosts.has(key)) {
            throw new Error("Cannot update a user post that has not been created")
        }
        this.userPosts.set(key, userPost)
    }
}