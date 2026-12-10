import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { ImageSize, ImageVariant } from "../../domain/images/imageAsset.js"
import {
    archivableImageUrl,
    postImageOrigins,
    replaceInlineImages,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import {
    archivedUrlFor,
    imageUrlFor,
    type ArchivedImage,
} from "../../domain/images/imageUrl.js"

/** Inline article images show at the article column's size (#80). */
const INLINE_IMAGE_SIZE = 1200

/** Archived images by normalized origin URL. */
export type ArchivedImages = ReadonlyMap<string, ArchivedImage>

/** Batch lookup of ready archives; one query per call. */
export interface ArchivedImageReader {
    find(originUrls: readonly string[]): Promise<ArchivedImages>
}

/** Used when no archive is configured: every image stays on its provider URL. */
export const noArchivedImages: ArchivedImageReader = {
    async find() {
        return new Map()
    },
}

/**
 * Reads ready assets and turns their bucket keys into public URLs under
 * `publicBaseUrl`. Only https archives are offered: the reader drops non-https
 * images, so an http base (local MinIO) keeps provider URLs instead of blanks.
 */
export function archivedImageReader(
    imageAssets: ImageAssetRepository,
    publicBaseUrl: string,
): ArchivedImageReader {
    const base = publicBaseUrl.replace(/\/+$/, "")
    if (!base.startsWith("https://")) return noArchivedImages
    return {
        async find(originUrls) {
            const unique = [...new Set(originUrls)]
            const archived = new Map<string, ArchivedImage>()
            if (unique.length === 0) return archived
            const assets = await imageAssets.findByOriginUrls(unique)
            for (const [originUrl, asset] of assets) {
                if (asset.status !== "ready") continue
                const urls: Partial<Record<ImageVariant, string>> = {}
                for (const [variant, key] of Object.entries(asset.variants)) {
                    if (key) urls[variant as ImageVariant] = `${base}/${key}`
                }
                archived.set(originUrl, { urls })
            }
            return archived
        },
    }
}

type PostImages = { imageUrl?: string; link: string; content: string }
type SourceImages = { imageUrl?: string }

/** The archive of a Post or Source's own image, if ready. */
function ownArchive(
    subject: SourceImages,
    images: ArchivedImages,
): { archivedImage?: ArchivedImage } {
    const origin = archivableImageUrl(subject.imageUrl)
    const archivedImage = origin ? images.get(origin) : undefined
    return archivedImage ? { archivedImage } : {}
}

/** A Post with its archived image attached and inline images rewritten. */
export function archivedPost<T extends PostImages>(
    post: T,
    images: ArchivedImages,
): T & { archivedImage?: ArchivedImage } {
    return {
        ...post,
        ...ownArchive(post, images),
        content: replaceInlineImages(post.content, post.link, (origin) => {
            const urls = images.get(origin)?.urls
            return urls ? archivedUrlFor(urls, INLINE_IMAGE_SIZE) : undefined
        }),
    }
}

export function archivedSource<T extends SourceImages>(
    source: T,
    images: ArchivedImages,
): T & { archivedImage?: ArchivedImage } {
    return { ...source, ...ownArchive(source, images) }
}

/** Posts and Sources with their archives, loaded in one batch. */
export async function withArchivedImages<
    P extends PostImages,
    S extends SourceImages = never,
>(
    reader: ArchivedImageReader,
    input: { posts?: readonly P[]; sources?: readonly S[] },
): Promise<{
    posts: (P & { archivedImage?: ArchivedImage })[]
    sources: (S & { archivedImage?: ArchivedImage })[]
}> {
    const posts = input.posts ?? []
    const sources = input.sources ?? []
    const images = await reader.find([
        ...posts.flatMap(postImageOrigins),
        ...sources.flatMap(sourceImageOrigins),
    ])
    return {
        posts: posts.map((post) => archivedPost(post, images)),
        sources: sources.map((source) => archivedSource(source, images)),
    }
}

/**
 * The URL to send for a Post or Source's own image: the archived variant for
 * `size` when ready, else the provider URL. No Source or Kind fallback; clients
 * keep their own.
 */
export function ownImageUrl(
    subject: { imageUrl?: string; archivedImage?: ArchivedImage },
    size: ImageSize,
): string | undefined {
    const image = imageUrlFor(
        { imageUrl: subject.imageUrl, archivedImage: subject.archivedImage },
        size,
    )
    return image.type === "image" ? image.url : undefined
}
