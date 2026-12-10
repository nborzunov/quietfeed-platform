import sharp, { type Metadata } from "sharp"
import {
    ImageRejected,
    type ImageFile,
    type ImageProcessor,
} from "../../application/images/imageArchive.js"
import { IMAGE_SIZES } from "../../domain/images/imageAsset.js"
import { collapsedFiles } from "../../domain/images/imageSizes.js"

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
 * Produces a WebP copy for each requested width (160/480/1200 by default;
 * never enlarged; animation kept) after checking the real format and pixel
 * count. The original bytes are not kept, and sizes the image is no wider
 * than share one file (#80).
 */
export function createSharpImageProcessor(
    options: { maxPixels?: number } = {},
): ImageProcessor {
    const maxPixels = options.maxPixels ?? MAX_IMAGE_PIXELS
    return {
        async process(bytes, sizes = IMAGE_SIZES) {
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

            // The width the picture is shown at, after its EXIF rotation.
            const shownWidth =
                metadata.autoOrient?.width ??
                ((metadata.orientation ?? 1) >= 5 ? height : width)
            const files: ImageFile[] = []
            try {
                for (const file of collapsedFiles(shownWidth, sizes)) {
                    const webp = await input(frames > 1)
                        .rotate()
                        .resize({
                            width: file.sizes[0]!,
                            withoutEnlargement: true,
                        })
                        .webp({ quality: 80 })
                        .toBuffer()
                    files.push({
                        variant: `${file.name}`,
                        sizes: file.sizes,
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
