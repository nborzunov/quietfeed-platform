import { IMAGE_SIZES, type ImageSize } from "./imageAsset.js"

/**
 * Every archived image is stored at the same sizes, `IMAGE_SIZES` (owner
 * decision 2026-12-10, #80): 160 for Source tiles and email thumbnails, 480 for
 * Post rows and the New Post email's hero, 1200 for images in article text.
 * No original is kept.
 */

/** The size images in article text show at: the largest stored size. */
export const INLINE_IMAGE_SIZE: ImageSize = IMAGE_SIZES[IMAGE_SIZES.length - 1]!

/**
 * The files to store for an image `width` pixels wide (after EXIF rotation):
 * one per size it is wider than, then one for the first size it fits and
 * every larger size. Copies are never enlarged, so those would all be the
 * same picture; they share one file, named after the first size it fits.
 */
export function collapsedFiles(
    width: number,
): { name: ImageSize; sizes: ImageSize[] }[] {
    const files: { name: ImageSize; sizes: ImageSize[] }[] = []
    for (const [index, size] of IMAGE_SIZES.entries()) {
        if (width <= size) {
            files.push({ name: size, sizes: IMAGE_SIZES.slice(index) })
            break
        }
        files.push({ name: size, sizes: [size] })
    }
    return files
}
