import {
    imageUses,
    postImageOrigins,
} from "../../domain/images/imageOrigins.js"
import {
    canHaveArticle,
    isSummaryOnly,
    RECENT_POSTS,
    replacesSummary,
} from "../../domain/posts/fullArticle.js"
import { readingLength } from "../../domain/posts/postLength.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import {
    siteWaitAfter,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
import { siteOf } from "../../domain/sources/site.js"
import type { SiteWaitRepository } from "../../domain/sources/siteWaitRepository.js"
import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ImageArchiveRequests } from "../images/imageArchive.js"

/** The article on a page, cleaned like a feed's; undefined when it has none. */
export type ReadArticle = (
    link: string,
    signal: AbortSignal,
) => Promise<{ title: string; content: string } | undefined>

export interface ArticleQueue {
    /** `tries` tells a new try from the one before it. */
    enqueueArticle(article: { postId: string; tries: number }): Promise<void>
}

export type AskForArticleDeps = {
    posts: Pick<PostRepository, "listNewest" | "claimArticle" | "endArticle">
    userPosts: Pick<UserPostRepository, "findWithPost">
    siteWaits: Pick<SiteWaitRepository, "heldUntil">
    articleQueue: ArticleQueue
    now: () => Date
}

/** `none`: the feed's text is all there is, at least for now. */
export type ArticleAnswer = "loading" | "ready" | "none"

/**
 * A reader opened the Post or saved it to Later: its full article starts
 * loading when its Source sends only summaries. Once for all readers, however
 * many ask at the same time.
 */
export async function askForArticle(
    input: { userId: string; postId: string },
    deps: AskForArticleDeps,
): Promise<ArticleAnswer> {
    const found = await deps.userPosts.findWithPost(input.userId, input.postId)
    if (!found) throw new MissingUserPost(input.userId, input.postId)
    const { post, source } = found
    if (post.article === "ready") return "ready"
    if (post.article === "none" || !canHaveArticle(post, source?.kind))
        return "none"
    const recent = await deps.posts.listNewest(post.rssLink, RECENT_POSTS)
    if (!isSummaryOnly(recent)) return "none"
    const now = deps.now()
    // The site asked us to wait: no page of its is asked for either.
    if (await deps.siteWaits.heldUntil(siteOf(post.link), now)) return "none"
    const claim = await deps.posts.claimArticle(post.id, now)
    if (!claim.claimed) return claim.state === "failed" ? "none" : claim.state
    try {
        await deps.articleQueue.enqueueArticle({
            postId: post.id,
            tries: claim.tries,
        })
    } catch (error) {
        await deps.posts.endArticle(post.id, { state: "failed" })
        throw error
    }
    return "loading"
}

export type LoadArticleDeps = {
    posts: Pick<PostRepository, "listByIds" | "endArticle">
    siteWaits: SiteWaitRepository
    readArticle: ReadArticle
    /** Resolves when the link's site may be asked again. */
    takeTurn: (link: string, signal: AbortSignal) => Promise<void>
    images: ImageArchiveRequests
    now: () => Date
}

/** Whether the page may answer another time; a refusal is its answer. */
function mayAnswerLater(error: unknown): boolean {
    if (!(error instanceof SourceUnavailable)) return true
    const { status } = error
    return status === undefined || status === 429 || status >= 500
}

/**
 * Loads a claimed Post's article from its page. What goes wrong is recorded
 * with the Post alone: a page's refusal says nothing about the Source's feed.
 */
export async function loadArticle(
    postId: string,
    deps: LoadArticleDeps,
    signal: AbortSignal,
): Promise<"ready" | "none" | "failed" | "gone"> {
    const [post] = await deps.posts.listByIds([postId])
    if (post?.article !== "loading") return "gone"
    const end = async (state: "none" | "failed") => {
        await deps.posts.endArticle(postId, { state })
        return state
    }
    let page
    try {
        await deps.takeTurn(post.link, signal)
        page = await deps.readArticle(post.link, signal)
    } catch (error) {
        // The server is stopping: the job runs again.
        signal.throwIfAborted()
        const now = deps.now()
        const wait = siteWaitAfter(error, now)
        if (wait) await deps.siteWaits.hold(siteOf(post.link), wait)
        return end(mayAnswerLater(error) ? "failed" : "none")
    }
    if (!page || !replacesSummary(post, page)) return end("none")
    const { content } = page
    await deps.posts.endArticle(postId, {
        state: "ready",
        content,
        lengthSeconds: readingLength(content),
    })
    const read = { link: post.link, content }
    await deps.images.request(postImageOrigins(read), {
        uses: imageUses({ posts: [read] }),
    })
    return "ready"
}
