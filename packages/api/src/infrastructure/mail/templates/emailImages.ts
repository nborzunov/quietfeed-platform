import type { EmailLinks } from "../../../application/delivery/deliveryDeps.js"
import type { ImageSize } from "../../../domain/images/imageAsset.js"
import {
    imageUrlFor,
    type PostImageSubject,
    type SourceImageSubject,
} from "../../../domain/images/imageUrl.js"
import type { SourceKind } from "../../../domain/sources/source.js"
import { safeHref } from "./html.js"

/**
 * Kind icons for Posts and Sources without any image. Email clients need a hosted
 * raster image, so these are static files of the web app (`packages/web/static/email/`).
 */
export const KIND_ICON_PATHS = {
    posts: "/email/kind-posts.png",
    video: "/email/kind-video.png",
    podcast: "/email/kind-podcast.png",
} as const satisfies Record<SourceKind, string>

/** The hosted Kind icon on the web app. */
export function kindIconUrl(
    kind: SourceKind | null | undefined,
    links: Pick<EmailLinks, "appUrl">,
): string {
    return links.appUrl(KIND_ICON_PATHS[kind ?? "posts"])
}

/**
 * An image for the subject at `size` (archived, then provider, then Source image),
 * or the hosted Kind icon when the chain ends there or the URL is not safe to link.
 */
export function emailImageUrl(
    subject: PostImageSubject | SourceImageSubject,
    size: ImageSize,
    links: Pick<EmailLinks, "appUrl">,
): string {
    const image = imageUrlFor(subject, size)
    if (image.type === "image" && safeHref(image.url)) return image.url
    const source = "source" in subject ? subject.source : subject
    return kindIconUrl(
        image.type === "kindIcon" ? image.kind : source.kind,
        links,
    )
}
