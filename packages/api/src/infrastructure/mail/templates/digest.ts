import type {
    EmailBody,
    EmailLinks,
    EmailTemplate,
} from "../../../application/delivery/deliveryDeps.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../../../application/images/archivedImages.js"
import type { Digest } from "../../../domain/digests/digest.js"
import type { DigestRepository } from "../../../domain/digests/digestRepository.js"
import { imageUrlFor, type ImageUrl } from "../../../domain/images/imageUrl.js"
import type { PostRepository } from "../../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../../domain/sources/sourceRepository.js"
import { markup, safeHref, type SafeHtml } from "./html.js"
import { EMAIL_COLORS, EMAIL_FONT, emailButton, emailLink } from "./layout.js"

/** Posts shown in a Digest email; the rest are "+N more — view in app". */
export const DIGEST_EMAIL_POST_LIMIT = 50

/**
 * Kind icons for Posts and Sources without any image. Email clients need a hosted
 * raster image, so these are static files of the web app (`packages/web/static/email/`).
 */
export const KIND_ICON_PATHS = {
    posts: "/email/kind-posts.png",
    video: "/email/kind-video.png",
    podcast: "/email/kind-podcast.png",
} as const

export interface DigestEmailDeps {
    digests: Pick<DigestRepository, "findById">
    posts: Pick<PostRepository, "listByIds">
    sources: Pick<SourceRepository, "listByLinks">
    /** Archived image URLs; without it Posts keep their provider images. */
    archivedImages?: ArchivedImageReader
}

const THUMBNAIL = 56
const SOURCE_IMAGE = 28

function count(value: number, one: string, many: string): string {
    return `${value} ${value === 1 ? one : many}`
}

function periodLabel(digest: Digest, timeZone: string): string {
    const format = new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone,
    })
    // ICU separates ranges with thin spaces; emails get plain ones.
    return format
        .formatRange(digest.periodStart, digest.periodEnd)
        .replace(/\s/g, " ")
}

function imageSrc(image: ImageUrl, links: EmailLinks): string | undefined {
    if (image.type === "image") return safeHref(image.url)
    return links.appUrl(KIND_ICON_PATHS[image.kind ?? "posts"])
}

function image(
    src: string | undefined,
    size: number,
    radius: number,
): SafeHtml {
    if (!src) return markup``
    return markup`<img src="${src}" width="${size}" height="${size}" alt="" style="display:block;width:${size}px;height:${size}px;border-radius:${radius}px;object-fit:cover;background:${EMAIL_COLORS.canvas};border:0">`
}

function postUrl(links: EmailLinks, rssLink: string, postId: string): string {
    const query = new URLSearchParams({ source: rssLink, post: postId })
    return links.appUrl(`/?${query}`)
}

/**
 * The Digest email: Posts grouped by Source with thumbnails, at most
 * DIGEST_EMAIL_POST_LIMIT of them, then "+N more — view in app" and "View in app".
 * The shared layout adds "Stop digest emails" and "Manage notifications".
 */
export function digestEmailTemplate(
    deps: DigestEmailDeps,
): EmailTemplate<"digest"> {
    return {
        async render({ subject, recipient, links }): Promise<EmailBody | null> {
            const digest = await deps.digests.findById(
                recipient.userId,
                subject.digestId,
            )
            if (!digest) return null

            const shownRefs = digest.posts.slice(0, DIGEST_EMAIL_POST_LIMIT)
            const [posts, sources] = await Promise.all([
                deps.posts.listByIds(shownRefs.map((ref) => ref.postId)),
                deps.sources.listByLinks([
                    ...new Set(digest.posts.map((ref) => ref.rssLink)),
                ]),
            ])
            const archived = await withArchivedImages(
                deps.archivedImages ?? noArchivedImages,
                { posts, sources },
            )
            const postById = new Map(
                archived.posts.map((post) => [post.id, post]),
            )
            const sourceByLink = new Map(
                archived.sources.map((source) => [source.rssLink, source]),
            )

            const groups = new Map<
                string,
                { rssLink: string; posts: typeof archived.posts }
            >()
            for (const ref of shownRefs) {
                const post = postById.get(ref.postId)
                if (!post) continue
                const group = groups.get(ref.rssLink) ?? {
                    rssLink: ref.rssLink,
                    posts: [],
                }
                group.posts.push(post)
                groups.set(ref.rssLink, group)
            }

            const kind = digest.frequency === "weekly" ? "weekly" : "daily"
            const total = count(digest.postCount, "Post", "Posts")
            const sourceCount = new Set(digest.posts.map((ref) => ref.rssLink))
                .size
            const summary = `${periodLabel(digest, recipient.timezone)} · ${total} from ${count(sourceCount, "Source", "Sources")}`
            const digestUrl = links.appUrl(
                `/digests/${encodeURIComponent(digest.id)}`,
            )
            const hidden = digest.postCount - shownRefs.length
            const font = `font-family:${EMAIL_FONT}`

            const htmlGroups = [...groups.values()].map((group) => {
                const source = sourceByLink.get(group.rssLink)
                const name = source?.title?.trim() || hostOf(group.rssLink)
                const sourceImage = source
                    ? imageSrc(imageUrlFor(source, 160), links)
                    : links.appUrl(KIND_ICON_PATHS.posts)
                const rows = group.posts.map((post) => {
                    const thumbnail = imageSrc(
                        imageUrlFor(
                            {
                                imageUrl: post.imageUrl,
                                archivedImage: post.archivedImage,
                                source: source ?? {},
                            },
                            160,
                        ),
                        links,
                    )
                    const title = post.title.trim() || "Untitled Post"
                    const snippet = post.contentSnippet.trim().slice(0, 160)
                    return markup`<tr data-post-row><td width="${THUMBNAIL}" valign="top" style="padding:8px 12px 8px 0;width:${THUMBNAIL}px">${image(thumbnail, THUMBNAIL, 12)}</td><td valign="top" style="padding:8px 0;${font}"><a href="${safeHref(postUrl(links, post.rssLink, post.id)) ?? digestUrl}" style="color:${EMAIL_COLORS.ink};font-size:16px;font-weight:700;line-height:1.375;text-decoration:none">${title}</a>${snippet ? markup`<div style="margin-top:4px;color:${EMAIL_COLORS.muted};font-size:14px;line-height:1.5">${snippet}</div>` : ""}</td></tr>`
                })
                return markup`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-top:1px solid ${EMAIL_COLORS.line}"><tr><td colspan="2" style="padding:16px 0 4px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="${SOURCE_IMAGE}" style="padding-right:10px">${image(sourceImage, SOURCE_IMAGE, 8)}</td><td style="${font};font-size:14px;font-weight:700;color:${EMAIL_COLORS.muted}">${name}</td></tr></table></td></tr>${rows}</table>`
            })

            const more =
                hidden > 0
                    ? markup`<p style="margin:20px 0 0;color:${EMAIL_COLORS.muted};font-size:14px">+${hidden} more — ${emailLink("view in app", digestUrl)}</p>`
                    : ""
            const html = markup`<h1 style="margin:0;font-size:24px;font-weight:700;line-height:1.25;color:${EMAIL_COLORS.ink}">Your ${kind} Digest</h1><p style="margin:6px 0 0;color:${EMAIL_COLORS.muted};font-size:14px">${summary}</p>${htmlGroups}${more}${emailButton("View in app", digestUrl)}`

            const textGroups = [...groups.values()].map((group) => {
                const source = sourceByLink.get(group.rssLink)
                const name = source?.title?.trim() || hostOf(group.rssLink)
                const lines = group.posts.map(
                    (post) =>
                        `- ${post.title.trim() || "Untitled Post"}\n  ${postUrl(links, post.rssLink, post.id)}`,
                )
                return [name, ...lines].join("\n")
            })
            const text = [
                `Your ${kind} Digest`,
                summary,
                "",
                textGroups.join("\n\n"),
                hidden > 0
                    ? `\n+${hidden} more — view in app: ${digestUrl}`
                    : "",
                "",
                `View in app: ${digestUrl}`,
            ].join("\n")

            return {
                subject: `Your ${kind} Digest: ${total}`,
                preheader: `${total} from ${count(sourceCount, "Source", "Sources")}`,
                html: html.value,
                text,
            }
        },
    }
}

function hostOf(rssLink: string): string {
    try {
        return new URL(rssLink).hostname.replace(/^www\./, "")
    } catch {
        return rssLink
    }
}
