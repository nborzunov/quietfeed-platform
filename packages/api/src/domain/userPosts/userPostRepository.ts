import type { UserPost } from "./userPost.js"

export interface UserPostRepository {
    find(userId: string, postId: string): Promise<UserPost | null>
    listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]>
    countUnreadByLinks(userId: string, rssLinks: string[]): Promise<Map<string, number>>
    addMissing(userPosts: UserPost[]): Promise<void>
    update(userPost: UserPost): Promise<void>
}
