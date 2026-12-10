import { IMAGE_SIZES, type ImageSize } from "./imageAsset.js"

/**
 * What an archived image is shown as: `artwork` (a Post's or Source's own
 * image, in lists, headers and emails) or `inline` (an image inside article text).
 */
export type ImageUse = "artwork" | "inline"

/**
 * The sizes each use is shown at (#80, decided from DESIGN.md and the sizes the
 * API asks for). Artwork: 160 for Source tiles (at most 3rem) and email
 * thumbnails, 480 for Post rows and the New Post email's hero (at most 552px).
 * Inline images: 1200 for the article column (at most 56rem). Nothing shows
 * artwork wider than 480 or inline images narrower than the column.
 */
export const IMAGE_SIZES_BY_USE: Readonly<
    Record<ImageUse, readonly ImageSize[]>
> = {
    artwork: [160, 480],
    inline: [1200],
}

/** The size inline article images show at: the largest inline size. */
export const INLINE_IMAGE_SIZE: ImageSize = Math.max(
    ...IMAGE_SIZES_BY_USE.inline,
) as ImageSize

/** Every size the uses need, ascending; an image of unknown use keeps every size. */
export function imageSizesFor(uses: readonly ImageUse[]): ImageSize[] {
    if (uses.length === 0) return [...IMAGE_SIZES]
    const sizes = new Set(uses.flatMap((use) => IMAGE_SIZES_BY_USE[use]))
    return IMAGE_SIZES.filter((size) => sizes.has(size))
}

/**
 * The files to store for an image `width` pixels wide: one group of sizes per
 * file. Copies are never enlarged, so the first size the image is no wider than
 * and every larger size would be the same picture: they share one file.
 */
export function collapsedSizes(
    width: number,
    sizes: readonly ImageSize[],
): ImageSize[][] {
    const ascending = [...new Set(sizes)].sort((left, right) => left - right)
    const groups: ImageSize[][] = []
    for (const [index, size] of ascending.entries()) {
        if (width <= size) {
            groups.push(ascending.slice(index))
            break
        }
        groups.push([size])
    }
    return groups
}

/**
 * The files to store (`collapsedSizes`), each with the size it is named
 * after. A file the image is no wider than is named after the first size on
 * the full ladder (`IMAGE_SIZES`) the image fits, so the same picture gets one
 * key whatever use asked for it (review round 1); any other file after its size.
 */
export function collapsedFiles(
    width: number,
    sizes: readonly ImageSize[],
): { name: ImageSize; sizes: ImageSize[] }[] {
    const fits = IMAGE_SIZES.find((size) => width <= size)
    return collapsedSizes(width, sizes).map((group) => {
        const head = group[0]!
        return {
            name: fits !== undefined && width <= head ? fits : head,
            sizes: group,
        }
    })
}
