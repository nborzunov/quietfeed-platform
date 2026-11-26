import { collectionOrder } from "../../domain/userPosts/collectionOrder.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export async function getCollection(
    input: { userId: string; collection: "favorite" | "later" },
    deps: {
        userPosts: UserPostRepository
        archivedImages?: ArchivedImageReader
    },
) {
    const items = await deps.userPosts.listCollection(
        input.userId,
        input.collection,
    )
    const { posts } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        {
            posts: items.map(({ post, userPost, source, subscribed }) => ({
                ...post,
                postId: post.id,
                read: userPost.readState === "read",
                favoriteAt: userPost.favoriteAt,
                laterAt: userPost.laterAt,
                sourceTitle: source?.title,
                kind: source?.kind,
                sourceUnavailable: source?.refresh.state.error,
                canSubscribe: source?.canSubscribe() ?? false,
                subscribed,
            })),
        },
    )
    return posts.sort((a, b) => collectionOrder(input.collection, a, b))
}
