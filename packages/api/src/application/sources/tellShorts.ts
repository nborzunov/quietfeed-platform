import type { Post } from "../../domain/posts/post.js"
import { youtubeVideo } from "../../domain/sources/youtubeVideo.js"

export interface ShortsCheck {
    /** Whether YouTube shows the video as a Short; undefined when it can't be told now. */
    isShort(videoId: string): Promise<boolean | undefined>
}

/** Videos asked for at the same time. */
const AT_ONCE = 5

/**
 * Which of the Posts are Shorts, by Post id; ones nobody can tell are left out
 * and count as normal videos. With `ask`, videos whose link doesn't say are
 * asked for at YouTube, until it fails to answer once.
 */
export async function tellShorts(
    posts: readonly Pick<Post, "id" | "link">[],
    check: ShortsCheck,
    ask: boolean,
): Promise<Map<string, boolean>> {
    const told = new Map<string, boolean>()
    const unclear: { postId: string; videoId: string }[] = []
    for (const { id, link } of posts) {
        const video = youtubeVideo(link)
        if (video?.linkedAsShort) told.set(id, true)
        else if (video) unclear.push({ postId: id, videoId: video.id })
    }
    if (!ask) return told
    for (let at = 0; at < unclear.length; at += AT_ONCE) {
        const answers = await Promise.all(
            unclear.slice(at, at + AT_ONCE).map(async (video) => ({
                ...video,
                isShort: await check.isShort(video.videoId),
            })),
        )
        for (const { postId, isShort } of answers)
            if (isShort !== undefined) told.set(postId, isShort)
        if (answers.some(({ isShort }) => isShort === undefined)) break
    }
    return told
}
