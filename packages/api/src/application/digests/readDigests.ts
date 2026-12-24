import {
    MissingDigest,
    type DigestSummary,
} from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { Post } from "../../domain/posts/post.js"
import type { Source } from "../../domain/sources/source.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface DigestReadDeps {
    digests: Pick<DigestRepository, "readContent" | "listByUser">
    /** Ready archives for images; `noArchivedImages` when the archive is off. */
    archivedImages: ArchivedImageReader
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
    const content = await deps.digests.readContent(input.userId, input.digestId)
    if (!content) throw new MissingDigest(input.userId, input.digestId)

    const { digest, entries } = content
    const sources = new Map<string, Source>()
    for (const entry of entries)
        if (entry.source) sources.set(entry.rssLink, entry.source)
    const archived = await withArchivedImages(deps.archivedImages, {
        posts: entries.map(({ post }) => post),
        sources: [...sources.values()],
    })
    const sourceByLink = new Map(
        archived.sources.map((source) => [source.rssLink, source]),
    )

    const groups = new Map<string, DigestGroup>()
    let unreadCount = 0
    for (const [index, { rssLink, state }] of entries.entries()) {
        const post = archived.posts[index]!
        const read = state ? state.readState === "read" : true
        if (!read) unreadCount++
        let group = groups.get(rssLink)
        if (!group) {
            group = {
                rssLink,
                source: sourceByLink.get(rssLink) ?? null,
                posts: [],
            }
            groups.set(rssLink, group)
        }
        group.posts.push({
            post,
            read,
            favoriteAt: state?.favoriteAt,
            laterAt: state?.laterAt,
        })
    }

    return {
        digest,
        unreadCount,
        groups: [...groups.values()],
    }
}
