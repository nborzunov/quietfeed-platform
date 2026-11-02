import type { UserPost } from "./userPost.js"

export interface UserPostRepository {
    find(userId: string, postId: string): Promise<UserPost | null>
    listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]>
    create(userPost: UserPost): Promise<void>
    update(userPost: UserPost): Promise<void>
}