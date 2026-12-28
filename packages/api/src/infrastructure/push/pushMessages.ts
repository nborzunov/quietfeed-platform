import type {
    PushMessage,
    PushMessages,
} from "../../application/push/pushDelivery.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { messages as m } from "../i18n/en.js"
import {
    digestPath,
    postPath,
    unreadSourcePath,
} from "../mail/templates/appPaths.js"
import { sourceName } from "../mail/templates/newPost.js"

/** Push services take about 4 KB, and systems show even less of a long title. */
const MAX_TITLE_LENGTH = 160

function clipped(title: string): string {
    const characters = [...title.replace(/\s+/g, " ").trim()]
    if (characters.length <= MAX_TITLE_LENGTH) return characters.join("")
    return `${characters.slice(0, MAX_TITLE_LENGTH - 1).join("")}…`
}

export function pushMessages(deps: {
    posts: Pick<PostRepository, "listByIds">
    sources: Pick<SourceRepository, "findByLink">
    digests: Pick<DigestRepository, "findById">
}): PushMessages {
    return {
        async compose({ userId, target }): Promise<PushMessage | null> {
            if (target.type === "digest") {
                const digest = await deps.digests.findById(
                    userId,
                    target.digestId,
                )
                if (!digest) return null
                return {
                    title: m.push.digest(digest.frequency, target.postCount),
                    body: target.titles
                        .map((title) => clipped(title) || m.digest.untitledPost)
                        .join("\n"),
                    url: digestPath(target.digestId),
                }
            }
            const source = clipped(
                sourceName(
                    await deps.sources.findByLink(target.rssLink),
                    target.rssLink,
                ),
            )
            if (target.type === "new_posts_burst")
                return {
                    title: m.push.newPosts(source, target.postIds.length),
                    body: "",
                    url: unreadSourcePath(target.rssLink),
                }
            const [post] = await deps.posts.listByIds([target.postId])
            if (!post) return null
            return {
                title: source,
                body: clipped(post.title) || m.newPost.from(source),
                url: postPath(target.rssLink, target.postId),
            }
        },
    }
}
