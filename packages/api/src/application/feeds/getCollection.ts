import { collectionOrder } from "../../domain/userPosts/collectionOrder.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export async function getCollection(
    input: { userId: string; collection: "favorite" | "later" },
    deps: {
        userPosts: UserPostRepository
        posts: PostRepository
        sources: SourceRepository
        subscriptions: SubscriptionRepository
        archivedImages?: ArchivedImageReader
    },
) {
    const marks = await deps.userPosts.listCollection(
        input.userId,
        input.collection,
    )
    const { posts } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts: await deps.posts.listByIds(marks.map((mark) => mark.postId)) },
    )
    const sources = await deps.sources.listByLinks([
        ...new Set(posts.map((post) => post.rssLink)),
    ])
    const subscriptions = await deps.subscriptions.listByUser(input.userId)
    return marks
        .flatMap((mark) => {
            const post = posts.find((post) => post.id === mark.postId)
            if (!post) return []
            const source = sources.find(
                (source) => source.rssLink === post.rssLink,
            )
            return [
                {
                    ...post,
                    postId: post.id,
                    read: mark.readState === "read",
                    favoriteAt: mark.favoriteAt,
                    laterAt: mark.laterAt,
                    sourceTitle: source?.title,
                    kind: source?.kind,
                    sourceUnavailable: source?.refresh.state.error,
                    canSubscribe: source?.canSubscribe() ?? false,
                    subscribed: subscriptions.some(
                        (subscription) => subscription.rssLink === post.rssLink,
                    ),
                },
            ]
        })
        .sort((a, b) => collectionOrder(input.collection, a, b))
}
