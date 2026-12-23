import type { EmailTemplate } from "../../../application/delivery/deliveryDeps.js"
import type { SourceImageSubject } from "../../../domain/images/imageUrl.js"
import { messages as m } from "../../i18n/en.js"
import { postPath, unreadSourcePath } from "./appPaths.js"
import { emailImageUrl } from "./emailImages.js"
import { markup, safeHref } from "./html.js"
import { EMAIL_COLORS, EMAIL_FONT, emailButton } from "./layout.js"
import {
    loadNewPosts,
    sourceHeader,
    sourceName,
    type NewPostTemplateDeps,
} from "./newPost.js"

/** Posts listed before "+N more"; the button opens them all. */
export const BURST_LISTED_POSTS = 5

/** "Source: N new Posts" — one email for a crawl's burst, opening the Source filtered to unread. */
export function newPostsBurstTemplate(
    deps: NewPostTemplateDeps,
): EmailTemplate<"new_posts_burst"> {
    return {
        async render({ subject, links }) {
            const { target } = subject
            const count = target.postIds.length
            const { posts, source } = await loadNewPosts(
                deps,
                target.rssLink,
                target.postIds.slice(0, BURST_LISTED_POSTS),
            )
            const name = sourceName(source, target.rssLink)
            const sourceImages: SourceImageSubject = source ?? {}
            const url = links.appUrl(unreadSourcePath(target.rssLink))
            const more = count - posts.length
            const rows = posts.map((post) => {
                const href =
                    safeHref(links.appUrl(postPath(target.rssLink, post.id))) ??
                    "#"
                const image = emailImageUrl(
                    { ...post, source: sourceImages },
                    160,
                    links,
                )
                return markup`<tr><td style="width:64px;padding:8px 0;vertical-align:top"><a href="${href}"><img src="${image}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;border-radius:10px;object-fit:cover;background:${EMAIL_COLORS.line}"></a></td><td style="padding:8px 0 8px 14px;vertical-align:middle;font-family:${EMAIL_FONT};font-size:16px;line-height:1.4"><a href="${href}" style="color:${EMAIL_COLORS.ink};font-weight:600;text-decoration:none">${post.title.trim() || name}</a></td></tr>`
            })
            const heading = m.newPosts.heading(count)
            const html = markup`${sourceHeader(sourceImages, name, links)}<h1 style="margin:0 0 12px;font-family:${EMAIL_FONT};font-size:22px;line-height:1.3;font-weight:700;color:${EMAIL_COLORS.ink}">${heading}</h1><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>${more > 0 ? markup`<p style="margin:8px 0 0;color:${EMAIL_COLORS.muted}">${m.newPosts.more(more)}</p>` : ""}${emailButton(m.newPosts.viewUnread, url)}`
            return {
                subject: `${name}: ${heading}`,
                preheader: posts.map((post) => post.title).join(" · "),
                html: html.value,
                text: [
                    `${name}: ${heading}`,
                    "",
                    ...posts.map((post) => `- ${post.title.trim() || name}`),
                    ...(more > 0 ? [m.newPosts.more(more)] : []),
                    "",
                    `${m.newPosts.viewUnread}: ${url}`,
                ].join("\n"),
            }
        },
    }
}
