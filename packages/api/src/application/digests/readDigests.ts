import {
    MissingDigest,
    type DigestSummary,
} from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface DigestReadDeps {
    digests: Pick<DigestRepository, "findById" | "listByUser">
    posts: Pick<PostRepository, "listByIds">
    sources: Pick<SourceRepository, "listByLinks">
    userPosts: Pick<UserPostRepository, "listByPostIds">
    archivedImages?: ArchivedImageReader
}

type Archived<T> = T & { archivedImage?: ArchivedImage }

/** A Digest Post with the user's current read, Favorite and Later state. */
export type DigestPostState = {
    post: Archived<Post>
    read: boolean
    favoriteAt?: Date
    laterAt?: Date
}

/** The Posts of one Source within a Digest, in Digest order. */
export type DigestGroup = {
    rssLink: string
    source: Archived<Source> | null
    posts: DigestPostState[]
}

export type DigestDetail = {
    digest: DigestSummary
    unreadCount: number
    groups: DigestGroup[]
}

/** Digest history, newest period first. */
export function listDigestHistory(
    input: { userId: string; page: PageRequest },
    deps: DigestReadDeps,
): Promise<Page<DigestSummary>> {
    return deps.digests.listByUser(input.userId, input.page)
}

/**
 * One Digest grouped by Source; groups follow the Digest order of their first Post.
 * Read, Favorite and Later are the user's current state, not a snapshot. A Post
 * without a stored state (it never reached the user's reading list) counts as read.
 */
export async function readDigest(
    input: { userId: string; digestId: string },
    deps: DigestReadDeps,
): Promise<DigestDetail> {
    const digest = await deps.digests.findById(input.userId, input.digestId)
    if (!digest) throw new MissingDigest(input.userId, input.digestId)

    const postIds = digest.posts.map((ref) => ref.postId)
    const rssLinks = [...new Set(digest.posts.map((ref) => ref.rssLink))]
    const [posts, sources, states] = await Promise.all([
        deps.posts.listByIds(postIds),
        deps.sources.listByLinks(rssLinks),
        deps.userPosts.listByPostIds(input.userId, postIds),
    ])
    const archived = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts, sources },
    )
    const postById = new Map(archived.posts.map((post) => [post.id, post]))
    const sourceByLink = new Map(
        archived.sources.map((source) => [source.rssLink, source]),
    )
    const stateById = new Map(states.map((state) => [state.postId, state]))

    const groups = new Map<string, DigestGroup>()
    let unreadCount = 0
    for (const ref of digest.posts) {
        const post = postById.get(ref.postId)
        if (!post) continue
        const state = stateById.get(ref.postId)
        const read = state ? state.readState === "read" : true
        if (!read) unreadCount++
        let group = groups.get(ref.rssLink)
        if (!group) {
            group = {
                rssLink: ref.rssLink,
                source: sourceByLink.get(ref.rssLink) ?? null,
                posts: [],
            }
            groups.set(ref.rssLink, group)
        }
        group.posts.push({
            post,
            read,
            favoriteAt: state?.favoriteAt,
            laterAt: state?.laterAt,
        })
    }

    return {
        digest: {
            id: digest.id,
            userId: digest.userId,
            frequency: digest.frequency,
            periodStart: digest.periodStart,
            periodEnd: digest.periodEnd,
            createdAt: digest.createdAt,
            postCount: digest.postCount,
        },
        unreadCount,
        groups: [...groups.values()],
    }
}
