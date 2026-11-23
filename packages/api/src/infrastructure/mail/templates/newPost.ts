import type {
    EmailLinks,
    EmailTemplate,
} from "../../../application/delivery/deliveryDeps.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../../../application/images/archivedImages.js"
import type { ImageSize } from "../../../domain/images/imageAsset.js"
import {
    imageUrlFor,
    type PostImageSubject,
    type SourceImageSubject,
} from "../../../domain/images/imageUrl.js"
import type { Post } from "../../../domain/posts/post.js"
import type { PostRepository } from "../../../domain/posts/postRepository.js"
import type { Source } from "../../../domain/sources/source.js"
import type { SourceRepository } from "../../../domain/sources/sourceRepository.js"
import { markup, safeHref, type SafeHtml } from "./html.js"
import { EMAIL_COLORS, EMAIL_FONT, emailButton } from "./layout.js"

export interface NewPostTemplateDeps {
    posts: PostRepository
    sources: SourceRepository
    /** Ready archives; absent means provider URLs. */
    archivedImages?: ArchivedImageReader
}

/**
 * Kind icons for emails, served by the web app from `packages/web/static/email/`
 * (email clients need a hosted raster image; the app renders its own icon component).
 */
export const KIND_ICON_PATH = {
    video: "/email/kind-video.png",
    podcast: "/email/kind-podcast.png",
    posts: "/email/kind-posts.png",
} as const

const SNIPPET_LENGTH = 220

/** The reader opened on one Post (raw links resolve like the app's compact keys). */
export function postPath(rssLink: string, postId: string): string {
    return `/?${new URLSearchParams({ source: rssLink, post: postId })}`
}

/** The reader opened on one Source with the Unread filter on. */
export function unreadSourcePath(rssLink: string): string {
    return `/?${new URLSearchParams({ source: rssLink, unread: "1" })}`
}

export function sourceName(source: Source | null, rssLink: string): string {
    const title = source?.title?.trim()
    if (title) return title
    try {
        return new URL(rssLink).hostname.replace(/^www\./, "")
    } catch {
        return rssLink
    }
}

/** An image for the subject at `size`, or the hosted Kind icon when the chain ends there. */
export function emailImageUrl(
    subject: PostImageSubject | SourceImageSubject,
    size: ImageSize,
    links: Pick<EmailLinks, "appUrl">,
): string {
    const image = imageUrlFor(subject, size)
    if (image.type === "image" && safeHref(image.url)) return image.url
    const kind =
        image.type === "kindIcon"
            ? (image.kind ?? "posts")
            : sourceKind(subject)
    return links.appUrl(KIND_ICON_PATH[kind])
}

function sourceKind(subject: PostImageSubject | SourceImageSubject) {
    const source = "source" in subject ? subject.source : subject
    return source.kind ?? "posts"
}

/** Posts and their Source with archived images, in one lookup. */
export async function loadNewPosts(
    deps: NewPostTemplateDeps,
    rssLink: string,
    postIds: readonly string[],
) {
    const [posts, source] = await Promise.all([
        deps.posts.listByIds([...postIds]),
        deps.sources.findByLink(rssLink),
    ])
    const archived = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts, sources: source ? [source] : [] },
    )
    const byId = new Map(archived.posts.map((post) => [post.id, post]))
    return {
        posts: postIds.flatMap((id) => byId.get(id) ?? []),
        source: archived.sources[0] ?? null,
    }
}

/** Source artwork (or Kind icon) and name, above the email's content. */
export function sourceHeader(
    source: SourceImageSubject,
    name: string,
    links: Pick<EmailLinks, "appUrl">,
): SafeHtml {
    const image = emailImageUrl(source, 160, links)
    return markup`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr><td style="width:40px;vertical-align:middle"><img src="${image}" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border-radius:10px;object-fit:cover;background:${EMAIL_COLORS.line}"></td><td style="padding-left:12px;vertical-align:middle;font-family:${EMAIL_FONT};font-size:15px;font-weight:600;color:${EMAIL_COLORS.muted}">${name}</td></tr></table>`
}

function snippet(post: Post): string {
    const text = (post.contentSnippet || post.summary || "")
        .replace(/\s+/g, " ")
        .trim()
    if (text.length <= SNIPPET_LENGTH) return text
    return `${text.slice(0, SNIPPET_LENGTH - 1).trimEnd()}…`
}

/** One new Post from a Notify Subscription: thumbnail, title, snippet and "Open Post". */
export function newPostTemplate(
    deps: NewPostTemplateDeps,
): EmailTemplate<"new_post"> {
    return {
        async render({ subject, links }) {
            const { target } = subject
            const { posts, source } = await loadNewPosts(deps, target.rssLink, [
                target.postId,
            ])
            const post = posts[0]
            if (!post) return null
            const name = sourceName(source, target.rssLink)
            const sourceImages: SourceImageSubject = source ?? {}
            const title = post.title.trim() || name
            const thumbnail = emailImageUrl(
                { ...post, source: sourceImages },
                480,
                links,
            )
            const url = links.appUrl(postPath(target.rssLink, post.id))
            const summary = snippet(post)
            const html = markup`${sourceHeader(sourceImages, name, links)}<a href="${safeHref(url) ?? "#"}" style="text-decoration:none"><img src="${thumbnail}" width="552" alt="" style="display:block;width:100%;max-width:552px;height:auto;border-radius:12px;background:${EMAIL_COLORS.line}"></a><h1 style="margin:20px 0 8px;font-family:${EMAIL_FONT};font-size:22px;line-height:1.3;font-weight:700;color:${EMAIL_COLORS.ink}">${title}</h1>${summary ? markup`<p style="margin:0;color:${EMAIL_COLORS.muted}">${summary}</p>` : ""}${emailButton("Open Post", url)}`
            return {
                subject: `${name}: ${title}`,
                preheader: summary || `New Post from ${name}`,
                html: html.value,
                text: [
                    `New Post from ${name}`,
                    "",
                    title,
                    ...(summary ? ["", summary] : []),
                    "",
                    `Open Post: ${url}`,
                ].join("\n"),
            }
        },
    }
}
