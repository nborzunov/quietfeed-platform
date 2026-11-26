import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import type { ImageBucket } from "../../application/images/imageArchive.js"

/** Objects live under content-hash keys and never change, so caches may keep them for a year. */
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable"

export interface S3ImageBucketOptions {
    bucket: string
    region: string
    /** Custom endpoint for S3-compatible storage such as MinIO or R2. */
    endpoint?: string
    accessKeyId?: string
    secretAccessKey?: string
    /** Path-style URLs (`endpoint/bucket/key`), needed by MinIO. */
    forcePathStyle?: boolean
}

/**
 * The image archive bucket on any S3-compatible store. Reads are served
 * publicly by the store (or a CDN in front of it) at `IMAGE_PUBLIC_BASE_URL`,
 * with the Cache-Control stored on each object.
 */
export class S3ImageBucket implements ImageBucket {
    readonly client: S3Client

    constructor(private readonly options: S3ImageBucketOptions) {
        this.client = new S3Client({
            region: options.region,
            endpoint: options.endpoint,
            forcePathStyle: options.forcePathStyle,
            credentials:
                options.accessKeyId && options.secretAccessKey
                    ? {
                          accessKeyId: options.accessKeyId,
                          secretAccessKey: options.secretAccessKey,
                      }
                    : undefined,
        })
    }

    async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
        await this.client.send(
            new PutObjectCommand({
                Bucket: this.options.bucket,
                Key: key,
                Body: bytes,
                ContentType: contentType,
                CacheControl: IMMUTABLE_CACHE_CONTROL,
            }),
        )
    }

    close(): void {
        this.client.destroy()
    }
}
