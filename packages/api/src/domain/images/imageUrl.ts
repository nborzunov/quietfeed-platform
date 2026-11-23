import type { SourceKind } from "../sources/source.js"
import type { ImageSize, ImageVariant } from "./imageAsset.js"

/** Public URLs of an archived image by variant. */
export type ArchivedImage = {
    urls: Partial<Record<ImageVariant, string>>
}

/** A Source as far as images are concerned; a `Source` entity satisfies it. */
export type SourceImageSubject = {
    kind?: SourceKind
    imageUrl?: string
    archivedImage?: ArchivedImage
}

/** A Post with its Source, so the chain can fall back to the Source image and Kind icon. */
export type PostImageSubject = {
    imageUrl?: string
    archivedImage?: ArchivedImage
    source: SourceImageSubject
}

/** Either an image URL, or the Kind icon the caller renders (web component, email asset). */
export type ImageUrl =
    | { type: "image"; url: string }
    | { type: "kindIcon"; kind: SourceKind | null }

/**
 * The image to show for a Post or Source at a given width. Fallback chain:
 * Post image → Source image → Kind icon. Archived variants win over provider URLs;
 * the smallest variant at least `size` wide is used, else the original.
 */
export function imageUrlFor(
    subject: PostImageSubject | SourceImageSubject,
    size: ImageSize,
): ImageUrl {
    if ("source" in subject) {
        const url = ownImage(subject, size)
        if (url) return { type: "image", url }
        return imageUrlFor(subject.source, size)
    }
    const url = ownImage(subject, size)
    if (url) return { type: "image", url }
    return { type: "kindIcon", kind: subject.kind ?? null }
}

const VARIANTS_BY_SIZE: readonly ImageVariant[] = ["160", "480", "1200"]

function ownImage(
    subject: { imageUrl?: string; archivedImage?: ArchivedImage },
    size: ImageSize,
): string | undefined {
    const urls = subject.archivedImage?.urls
    if (urls) {
        const fitting = VARIANTS_BY_SIZE.filter(
            (variant) => Number(variant) >= size,
        )
        for (const variant of [...fitting, "original" as const]) {
            if (urls[variant]) return urls[variant]
        }
    }
    return subject.imageUrl || undefined
}
