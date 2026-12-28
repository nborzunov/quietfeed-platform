import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

/**
 * Which of these Posts are unread for the reader, in the order asked. A Post
 * with nothing stored for them is read (`UserPost.byDefault`).
 */
export async function unreadAmong(
    input: { userId: string; postIds: string[] },
    deps: { userPosts: Pick<UserPostRepository, "listByPostIds"> },
): Promise<string[]> {
    const stored = await deps.userPosts.listByPostIds(
        input.userId,
        input.postIds,
    )
    const unread = new Set(
        stored
            .filter(({ readState }) => readState === "unread")
            .map(({ postId }) => postId),
    )
    return input.postIds.filter((postId) => unread.has(postId))
}
