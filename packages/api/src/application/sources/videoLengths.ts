import { Post } from "../../domain/posts/post.js"
import { youtubeVideo } from "../../domain/sources/youtubeVideo.js"

export interface VideoLengths {
    /**
     * Seconds by YouTube video id; a video nobody can tell about is left out.
     * Never rejects, and answers at once while it can't ask.
     */
    of(videoIds: readonly string[]): Promise<ReadonlyMap<string, number>>
}

/** How long the YouTube videos among the Posts take, by Post id. */
export async function tellLengths(
    posts: readonly Pick<Post, "id" | "link">[],
    lengths: VideoLengths,
): Promise<Map<string, number>> {
    const videoIds = new Map(
        posts.flatMap(({ id, link }) => {
            const video = youtubeVideo(link)
            return video ? [[id, video.id] as const] : []
        }),
    )
    if (videoIds.size === 0) return new Map()
    const told = await lengths.of([...new Set(videoIds.values())])
    return new Map(
        [...videoIds].flatMap(([postId, videoId]) => {
            const length = told.get(videoId)
            return length ? [[postId, length] as const] : []
        }),
    )
}

export function withLengths(
    posts: readonly Post[],
    lengths: ReadonlyMap<string, number>,
): Post[] {
    return posts.map((post) => {
        const lengthSeconds = lengths.get(post.id)
        return lengthSeconds ? new Post({ ...post, lengthSeconds }) : post
    })
}
