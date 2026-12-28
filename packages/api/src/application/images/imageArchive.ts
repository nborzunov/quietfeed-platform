import type { ImageSize, ImageVariant } from "../../domain/images/imageAsset.js"
import type { ImageUses } from "../../domain/images/imageOrigins.js"

/**
 * The provider image cannot be archived and retrying will not help: a blocked
 * address, oversize body, non-image content, undecodable pixels or a 4xx answer.
 * The asset is marked failed and readers keep the provider URL.
 */
export class ImageRejected extends Error {
    constructor(message: string) {
        super(message)
        this.name = "ImageRejected"
    }
}

export interface FetchedImage {
    bytes: Buffer
    /** The Content-Type the provider declared. */
    contentType: string
}

/** Downloads one provider image; throws `ImageRejected` for permanent refusals. */
export interface ImageFetcher {
    fetch(
        url: string,
        options?: { signal?: AbortSignal },
    ): Promise<FetchedImage>
}

export interface ImageFile {
    /** The size the file is named after: the smallest it stands for. */
    variant: ImageVariant
    /**
     * Every requested size this one file stands for (#80): sizes the image is
     * no wider than share it. Just `variant` when omitted.
     */
    sizes?: readonly ImageSize[]
    bytes: Buffer
    contentType: string
    /** File extension without the dot. */
    extension: string
}

/**
 * Turns fetched bytes into the stored files for `sizes` (every size when
 * omitted); throws `ImageRejected` for bad input.
 */
export interface ImageProcessor {
    process(bytes: Buffer, sizes?: readonly ImageSize[]): Promise<ImageFile[]>
}

/** S3-compatible object storage with public, immutable reads. */
export interface ImageBucket {
    put(key: string, bytes: Buffer, contentType: string): Promise<void>
}

/** The bucket as the one-off cleanup (#80) needs it: read and delete objects too. */
export interface PrunableImageBucket extends ImageBucket {
    /** The object's bytes, or null when there is no such object. */
    get(key: string): Promise<Buffer | null>
    /** Deletes the objects; a key without an object is not an error. */
    delete(keys: readonly string[]): Promise<void>
}

/**
 * How soon an image is archived: `normal` for what polling just found,
 * `low` for bulk work (older Posts) that waits behind every normal image.
 */
export type ImageArchivePriority = "normal" | "low"

export interface ImageArchiveOptions {
    priority?: ImageArchivePriority
    /**
     * How each image is shown, by normalized URL (`imageUses`), so it is
     * stored only in the sizes that needs (#80). An image without an entry
     * keeps every size.
     */
    uses?: ImageUses
}

/** Adds archive jobs; one job per origin URL however often it is asked. */
export interface ImageArchiveQueue {
    enqueue(originUrls: string[], options?: ImageArchiveOptions): Promise<void>
}

/**
 * Asks for images to be archived. Implementations never reject: a failure to
 * queue is logged and the backfill picks the image up later.
 */
export interface ImageArchiveRequests {
    request(originUrls: string[], options?: ImageArchiveOptions): Promise<void>
}

/** The archive is off: nothing is archived. */
export const noImageArchive: ImageArchiveRequests = { async request() {} }

/** Content-addressed key: identical bytes from any URL share their objects. */
export function imageObjectKey(
    contentHash: string,
    variant: ImageVariant,
    extension: string,
): string {
    return `images/${contentHash.slice(0, 2)}/${contentHash}/${variant}.${extension}`
}
