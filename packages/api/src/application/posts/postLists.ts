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
import { carriesShortPosts } from "../../domain/sources/sourceLink.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { Playback } from "../../domain/userPosts/playback.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type {
    ListedPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import type { LiveEventLog, LiveEvents } from "../events/liveEvents.js"
import {
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"
import type { OlderPostsHook } from "../sources/olderPosts.js"
import { announceReadChanges } from "../userPosts/userPostEvents.js"

export interface PostListDeps {
    userPosts: UserPostRepository
    subscriptions: Pick<SubscriptionRepository, "find">
    /** Resolves a Topic's Sources. */
    topics: Pick<TopicRepository, "load">
    archivedImages: ArchivedImageReader
}

/** A list as a request names it: a Topic by its id. */
export type PostListRequestScope =
    | Exclude<PostListScope, { list: "topic" }>
    | { list: "topic"; topicId: string }

export type PostListRequest = {
    userId: string
    scope: PostListRequestScope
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
    /** How long the Post takes, in seconds; absent while unknown. */
    lengthSeconds?: number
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
    /** A short social Post: its title is only the start of its plain text. */
    short?: boolean
    /** Why the Post is muted for the reader. */
    muted?:
        { reason: "rule"; ruleId: string; phrase: string } | { reason: "short" }
}

/** An opened Post: its row plus its content (inline images point at archives). */
export type OpenedPost = PostListItem & {
    content: string
    /** What the app's own player plays: an RSS podcast's episode. */
    audioUrl?: string
    /** The content is the whole article, loaded from the Post's page. */
    fullArticle?: true
}

export type PostListPage = Page<PostListItem> & {
    /** Where the list ends so far (`ListedPage.endCursor`). */
    endCursor: string | null
    /** Only on the first page (no cursor). */
    first?: {
        /** Mark all as read covers Posts found up to this moment. */
        foundBefore: Date
        /** Posts in the list with its filters. */
        count: number
        /** Posts in the list without its filters, muted ones too. */
        listCount: number
    }
}

/**
 * The list's scope with what it covers: a Subscription must be active, and a
 * Topic covers the Sources of every Subscription under it.
 */
async function resolveScope(
    deps: Pick<PostListDeps, "subscriptions" | "topics">,
    userId: string,
    scope: PostListRequestScope,
): Promise<PostListScope> {
    if (scope.list === "subscription") {
        const subscription = await deps.subscriptions.find(
            userId,
            scope.rssLink,
        )
        if (!subscription || subscription.removedAt) throw new NotSubscribed()
    }
    if (scope.list !== "topic") return scope
    const tree = await deps.topics.load(userId)
    return { ...scope, rssLinks: tree.subscriptionsUnder(scope.topicId) }
}

function mutedView({ userPost: { mute }, mutePhrase }: ListedPost) {
    if (!mute) return undefined
    return mute.kind === "short"
        ? { reason: "short" as const }
        : {
              reason: "rule" as const,
              ruleId: mute.ruleId,
              phrase: mutePhrase ?? "",
          }
}

function toItem(row: ListedPost) {
    const { userPost, post, source, subscribed } = row
    const muted = mutedView(row)
    return {
        postId: post.id,
        rssLink: post.rssLink,
        title: post.title,
        link: post.link,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
        contentSnippet: post.contentSnippet,
        ...(post.lengthSeconds ? { lengthSeconds: post.lengthSeconds } : {}),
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
        ...(carriesShortPosts(post.rssLink) ? { short: true } : {}),
        ...(muted ? { muted } : {}),
    }
}

/** Rows as the reader shows them, with their images' archived copies. */
export async function listedItems(
    rows: ListedPost[],
    archivedImages: ArchivedImageReader,
): Promise<PostListItem[]> {
    const { posts } = await withArchivedImages(archivedImages, {
        posts: rows.map((row) => ({ ...toItem(row), content: "" })),
    })
    return posts.map(({ content: _content, ...item }) => item)
}

/**
 * One page of a Post list, without Post content. The first page also says
 * when the list loaded (for Mark all as read) and how many Posts it holds.
 */
export async function listPosts(
    input: PostListRequest & { page: PageRequest },
    deps: PostListDeps,
): Promise<PostListPage> {
    const scope = await resolveScope(deps, input.userId, input.scope)
    const list = postList({ ...input, scope })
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
                      postList({
                          userId: input.userId,
                          scope,
                          filters: { showMuted: true },
                      }),
                  ),
              ]),
    ])
    return {
        items: await listedItems(page.items, deps.archivedImages),
        nextCursor: page.nextCursor,
        endCursor: page.endCursor,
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

/**
 * The reader reached the end of a Subscription's or a Topic's list: each of
 * its Sources still loading older Posts gets its next page sooner. Returns
 * those Sources; the list continues as their pages are stored.
 */
export async function reachListEnd(
    input: {
        userId: string
        scope: Extract<PostListRequestScope, { list: "subscription" | "topic" }>
    },
    deps: Pick<PostListDeps, "subscriptions" | "topics"> & {
        olderPosts: Pick<OlderPostsHook, "hurry">
    },
): Promise<string[]> {
    const scope = await resolveScope(deps, input.userId, input.scope)
    const rssLinks =
        scope.list === "subscription"
            ? [scope.rssLink]
            : scope.list === "topic"
              ? scope.rssLinks
              : []
    if (rssLinks.length === 0) return []
    return deps.olderPosts.hurry(rssLinks)
}

/** Opening a Post loads its content. */
export async function openPost(
    input: { userId: string; postId: string },
    deps: Pick<PostListDeps, "userPosts" | "archivedImages">,
): Promise<OpenedPost> {
    const found = await deps.userPosts.findWithPost(input.userId, input.postId)
    if (!found) throw new MissingUserPost(input.userId, input.postId)
    const { posts } = await withArchivedImages(deps.archivedImages, {
        posts: [
            {
                ...toItem({ ...found, post: postSummary(found.post) }),
                content: found.post.content,
            },
        ],
    })
    const { audioUrl } = found.post
    return {
        ...posts[0]!,
        // An article read aloud opens as an article.
        ...(audioUrl && found.source?.kind === "podcast" ? { audioUrl } : {}),
        ...(found.post.article === "ready"
            ? { fullArticle: true as const }
            : {}),
    }
}

export type ReadChangeDeps = {
    userPosts: UserPostRepository
    subscriptions: Pick<SubscriptionRepository, "find">
    topics: Pick<TopicRepository, "load">
    events: LiveEvents
    log: LiveEventLog
}

/**
 * Marks read the unread Posts of New posts, a Subscription or a Topic after its filters,
 * found before `foundBefore` (the list's first page). Returns the batch that
 * Undo names and how many Posts it changed.
 */
export async function markListRead(
    input: PostListRequest & { foundBefore: Date },
    deps: ReadChangeDeps,
): Promise<{ batchId: string; count: number }> {
    const scope = await resolveScope(deps, input.userId, input.scope)
    const marking = markAllAsRead(
        postList({ ...input, scope }),
        input.foundBefore,
    )
    const batchId = randomUUID()
    const changed = await deps.userPosts.markAllRead(marking, batchId)
    await announceReadChanges(deps, input.userId, changed)
    return { batchId, count: changed.length }
}

/** Undo of Mark all as read: exactly the Posts that batch marked (and nothing changed since) become unread. */
export async function markPostsUnread(
    input: { userId: string; batchId: string },
    deps: ReadChangeDeps,
): Promise<{ count: number }> {
    const changed = await deps.userPosts.markUnread(input.userId, input.batchId)
    await announceReadChanges(deps, input.userId, changed)
    return { count: changed.length }
}
