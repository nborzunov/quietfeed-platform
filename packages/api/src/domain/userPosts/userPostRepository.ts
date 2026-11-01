import type { UserPost } from "./userPost.js"

export interface UserPostRepository {
    find(userId: string, postId: string): Promise<UserPost | null>
    listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]>
    save(userPost: UserPost): Promise<void>
}