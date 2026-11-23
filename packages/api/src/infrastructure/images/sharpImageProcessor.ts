import sharp, { type Metadata } from "sharp"
import {
    ImageRejected,
    type ImageFile,
    type ImageProcessor,
} from "../../application/images/imageArchive.js"
import { IMAGE_SIZES } from "../../domain/images/imageAsset.js"

/** 40 megapixels; larger images (and decompression bombs) are refused before decoding. */
export const MAX_IMAGE_PIXELS = 40_000_000

/** Raster formats we keep; SVG and everything else is refused. */
const FORMATS: Record<string, { contentType: string; extension: string }> = {
    jpeg: { contentType: "image/jpeg", extension: "jpg" },
    png: { contentType: "image/png", extension: "png" },
    webp: { contentType: "image/webp", extension: "webp" },
    gif: { contentType: "image/gif", extension: "gif" },
}

function formatOf(metadata: Metadata) {
    if (metadata.format === "heif" && metadata.compression === "av1")
        return { contentType: "image/avif", extension: "avif" }
    return metadata.format ? FORMATS[metadata.format] : undefined
}

function exceedsPixelLimit(error: unknown): boolean {
    return error instanceof Error && /pixel limit/i.test(error.message)
}

/**
 * Produces 160/480/1200 px wide WebP variants (never enlarged; animation kept)
 * plus the original bytes, after checking the real format and pixel count.
 */
export function createSharpImageProcessor(
    options: { maxPixels?: number } = {},
): ImageProcessor {
    const maxPixels = options.maxPixels ?? MAX_IMAGE_PIXELS
    return {
        async process(bytes) {
            const input = (animated: boolean) =>
                sharp(bytes, {
                    limitInputPixels: maxPixels,
                    failOn: "error",
                    animated,
                })
            let metadata: Metadata
            try {
                metadata = await input(false).metadata()
            } catch (error) {
                if (exceedsPixelLimit(error))
                    throw new ImageRejected("Image exceeds the pixel limit")
                throw new ImageRejected("Image could not be read")
            }
            const format = formatOf(metadata)
            if (!format)
                throw new ImageRejected("Image format is not supported")
            const width = metadata.width ?? 0
            const height = metadata.pageHeight ?? metadata.height ?? 0
            const frames = metadata.pages ?? 1
            if (width === 0 || height === 0)
                throw new ImageRejected("Image has no pixels")
            if (width * height * frames > maxPixels)
                throw new ImageRejected("Image exceeds the pixel limit")

            const files: ImageFile[] = [
                {
                    variant: "original",
                    bytes,
                    contentType: format.contentType,
                    extension: format.extension,
                },
            ]
            try {
                for (const size of IMAGE_SIZES) {
                    const webp = await input(frames > 1)
                        .rotate()
                        .resize({ width: size, withoutEnlargement: true })
                        .webp({ quality: 80 })
                        .toBuffer()
                    files.push({
                        variant: String(size) as ImageFile["variant"],
                        bytes: webp,
                        contentType: "image/webp",
                        extension: "webp",
                    })
                }
            } catch (error) {
                if (exceedsPixelLimit(error))
                    throw new ImageRejected("Image exceeds the pixel limit")
                throw new ImageRejected("Image could not be decoded")
            }
            return files
        },
    }
}
