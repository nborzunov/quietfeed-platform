import { randomUUID } from "node:crypto"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import { postSummary } from "../../domain/posts/post.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import {
    markAllAsRead,
    postList,
    type PostListFilters,
    type PostListOrder,
    type PostListScope,
} from "../../domain/posts/postList.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { Playback } from "../../domain/userPosts/playback.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import type {
    ListedPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import type { LiveEventLog, LiveEvents } from "../events/liveEvents.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"
import { announceReadChanges } from "../userPosts/userPostEvents.js"

export interface PostListDeps {
    userPosts: UserPostRepository
    subscriptions: Pick<SubscriptionRepository, "find">
    archivedImages?: ArchivedImageReader
}

export type PostListRequest = {
    userId: string
    scope: PostListScope
    filters?: Partial<PostListFilters>
    order?: PostListOrder
}

/** A Post list row: what the reader shows before the Post is opened. */
export type PostListItem = {
    postId: string
    rssLink: string
    title: string
    link: string
    publishedAt?: Date
    contentSnippet: string
    imageUrl?: string
    archivedImage?: ArchivedImage
    read: boolean
    favoriteAt?: Date
    laterAt?: Date
    /** Where the reader stopped a video or podcast. */
    playback?: Playback
    sourceTitle?: string
    kind?: SourceKind
    sourceUnavailable?: string
    canSubscribe: boolean
    subscribed: boolean
}

/** An opened Post: its row plus its content (inline images point at archives). */
export type OpenedPost = PostListItem & { content: string }

export type PostListPage = Page<PostListItem> & {
    /** Only on the first page (no cursor). */
    first?: {
        /** Mark all as read covers Posts found up to this moment. */
        foundBefore: Date
        /** Posts in the list with its filters. */
        count: number
        /** Posts in the list without its filters. */
        listCount: number
    }
}

async function requireSubscription(
    deps: Pick<PostListDeps, "subscriptions">,
    userId: string,
    scope: PostListScope,
) {
    if (scope.list !== "subscription") return
    const subscription = await deps.subscriptions.find(userId, scope.rssLink)
    if (!subscription || subscription.removedAt) throw new NotSubscribed()
}

function toItem({ userPost, post, source, subscribed }: ListedPost) {
    return {
        postId: post.id,
        rssLink: post.rssLink,
        title: post.title,
        link: post.link,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
        contentSnippet: post.contentSnippet,
        ...(post.imageUrl || post.leadImageUrl
            ? { imageUrl: post.imageUrl ?? post.leadImageUrl }
            : {}),
        read: userPost.readState === "read",
        ...(userPost.favoriteAt ? { favoriteAt: userPost.favoriteAt } : {}),
        ...(userPost.laterAt ? { laterAt: userPost.laterAt } : {}),
        ...(userPost.playback
            ? {
                  playback: {
                      position: userPost.playback.position,
                      duration: userPost.playback.duration,
                  },
              }
            : {}),
        ...(source?.title ? { sourceTitle: source.title } : {}),
        ...(source?.kind ? { kind: source.kind } : {}),
        ...(source?.refresh.state.error
            ? { sourceUnavailable: source.refresh.state.error }
            : {}),
        canSubscribe: source?.canSubscribe() ?? false,
        subscribed,
    }
}

/**
 * One page of a Post list, without Post content. The first page also says
 * when the list loaded (for Mark all as read) and how many Posts it holds.
 */
export async function listPosts(
    input: PostListRequest & { page: PageRequest },
    deps: PostListDeps,
): Promise<PostListPage> {
    await requireSubscription(deps, input.userId, input.scope)
    const list = postList(input)
    // The database's clock, which also stamps when crawls found Posts.
    const foundBefore = input.page.cursor
        ? undefined
        : await deps.userPosts.currentTime()
    const [page, counts] = await Promise.all([
        deps.userPosts.listPage(list, input.page),
        input.page.cursor
            ? undefined
            : Promise.all([
                  deps.userPosts.countList(list),
                  deps.userPosts.countList(
                      postList({ userId: input.userId, scope: input.scope }),
                  ),
              ]),
    ])
    const { posts } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts: page.items.map((row) => ({ ...toItem(row), content: "" })) },
    )
    return {
        items: posts.map(({ content: _content, ...item }) => item),
        nextCursor: page.nextCursor,
        ...(counts
            ? {
                  first: {
                      foundBefore: foundBefore!,
                      count: counts[0],
                      listCount: counts[1],
                  },
              }
            : {}),
    }
}

/** Opening a Post loads its content. */
export async function openPost(
    input: { userId: string; postId: string },
    deps: Pick<PostListDeps, "userPosts" | "archivedImages">,
): Promise<OpenedPost> {
    const found = await deps.userPosts.findWithPost(input.userId, input.postId)
    if (!found) throw new MissingUserPost(input.userId, input.postId)
    const { posts } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        {
            posts: [
                {
                    ...toItem({ ...found, post: postSummary(found.post) }),
                    content: found.post.content,
                },
            ],
        },
    )
    return posts[0]!
}

export type ReadChangeDeps = {
    userPosts: UserPostRepository
    subscriptions: Pick<SubscriptionRepository, "find">
    events?: LiveEvents
    log?: LiveEventLog
}

async function announce(
    deps: ReadChangeDeps,
    userId: string,
    changed: UserPost[],
) {
    if (deps.events)
        await announceReadChanges(
            { events: deps.events, userPosts: deps.userPosts, log: deps.log },
            userId,
            changed,
        )
}

/**
 * Marks read the unread Posts of New posts or a Subscription after its filters,
 * found before `foundBefore` (the list's first page). Returns the batch that
 * Undo names and how many Posts it changed.
 */
export async function markListRead(
    input: PostListRequest & { foundBefore: Date },
    deps: ReadChangeDeps,
): Promise<{ batchId: string; count: number }> {
    await requireSubscription(deps, input.userId, input.scope)
    const marking = markAllAsRead(postList(input), input.foundBefore)
    const batchId = randomUUID()
    const changed = await deps.userPosts.markAllRead(marking, batchId)
    await announce(deps, input.userId, changed)
    return { batchId, count: changed.length }
}

/** Undo of Mark all as read: exactly the Posts that batch marked (and nothing changed since) become unread. */
export async function markPostsUnread(
    input: { userId: string; batchId: string },
    deps: ReadChangeDeps,
): Promise<{ count: number }> {
    const changed = await deps.userPosts.markUnread(input.userId, input.batchId)
    await announce(deps, input.userId, changed)
    return { count: changed.length }
}
