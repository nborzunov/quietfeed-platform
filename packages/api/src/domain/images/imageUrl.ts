import type { SourceKind } from "../sources/source.js"
import { IMAGE_SIZES, type ImageSize, type ImageVariant } from "./imageAsset.js"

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
 * the smallest variant at least `size` wide is used, else the largest stored.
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

/**
 * The stored copy to show at `size`: the smallest at least that wide, else the
 * largest stored (no original is kept, #80). Undefined when nothing is stored.
 */
export function archivedUrlFor(
    urls: Partial<Record<ImageVariant, string>>,
    size: ImageSize,
): string | undefined {
    const stored = IMAGE_SIZES.filter((variant) => urls[`${variant}`])
    const fitting = stored.find((variant) => variant >= size) ?? stored.at(-1)
    return fitting === undefined ? undefined : urls[`${fitting}`]
}

function ownImage(
    subject: { imageUrl?: string; archivedImage?: ArchivedImage },
    size: ImageSize,
): string | undefined {
    const urls = subject.archivedImage?.urls
    const archived = urls ? archivedUrlFor(urls, size) : undefined
    return archived ?? (subject.imageUrl || undefined)
}
