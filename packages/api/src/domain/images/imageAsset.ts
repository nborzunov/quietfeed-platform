/** Widths, in pixels, of the archived WebP variants. */
export const IMAGE_SIZES = [160, 480, 1200] as const

export type ImageSize = (typeof IMAGE_SIZES)[number]

/**
 * A stored WebP copy by the width it is for. Sizes the image is no wider than
 * share one file, so several variants may name the same key (#80). The original
 * bytes are not kept.
 */
export type ImageVariant = `${ImageSize}`

export type ImageAssetStatus = "pending" | "ready" | "failed"

export const IMAGE_ASSET_STATUSES: readonly ImageAssetStatus[] = [
    "pending",
    "ready",
    "failed",
]

export class InvalidImageAsset extends Error {
    constructor(message: string) {
        super(message)
    }
}

/**
 * The permanent archive of one provider image URL (Post thumbnail, Source image or
 * inline article image). Identified by its origin URL; stored once under content-hash
 * keys. While pending or failed, readers keep using the provider URL.
 */
export class ImageAsset {
    readonly originUrl: string
    readonly status: ImageAssetStatus
    /** SHA-256 hex of the fetched bytes; set once ready. */
    readonly contentHash?: string
    /** Bucket object keys by variant. */
    readonly variants: Partial<Record<ImageVariant, string>>
    readonly attempts: number
    readonly lastError?: string
    readonly createdAt: Date
    readonly updatedAt: Date

    constructor(input: {
        originUrl: string
        status?: ImageAssetStatus
        contentHash?: string
        variants?: Partial<Record<ImageVariant, string>>
        attempts?: number
        lastError?: string
        createdAt: Date
        updatedAt?: Date
    }) {
        const originUrl = input.originUrl.trim()
        if (originUrl.length === 0)
            throw new InvalidImageAsset("Origin URL is required")
        const status = input.status ?? "pending"
        if (!IMAGE_ASSET_STATUSES.includes(status))
            throw new InvalidImageAsset("Image status is invalid")
        if (status === "ready" && !input.contentHash)
            throw new InvalidImageAsset("A ready image has a content hash")
        const attempts = input.attempts ?? 0
        if (!Number.isInteger(attempts) || attempts < 0)
            throw new InvalidImageAsset("Attempts must be a whole number")

        this.originUrl = originUrl
        this.status = status
        this.contentHash = input.contentHash
        this.variants = { ...(input.variants ?? {}) }
        this.attempts = attempts
        this.lastError = input.lastError
        this.createdAt = input.createdAt
        this.updatedAt = input.updatedAt ?? input.createdAt
    }

    recordAttempt(at: Date): ImageAsset {
        return new ImageAsset({
            ...this,
            attempts: this.attempts + 1,
            updatedAt: at,
        })
    }

    markReady(
        at: Date,
        stored: {
            contentHash: string
            variants: Partial<Record<ImageVariant, string>>
        },
    ): ImageAsset {
        return new ImageAsset({
            ...this,
            status: "ready",
            contentHash: stored.contentHash,
            variants: stored.variants,
            lastError: undefined,
            updatedAt: at,
        })
    }

    markFailed(at: Date, error: string): ImageAsset {
        return new ImageAsset({
            ...this,
            status: "failed",
            lastError: error,
            updatedAt: at,
        })
    }
}
