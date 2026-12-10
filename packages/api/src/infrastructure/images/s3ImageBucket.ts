import {
    DeleteObjectsCommand,
    GetObjectCommand,
    NoSuchKey,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3"
import type { PrunableImageBucket } from "../../application/images/imageArchive.js"

/**
 * A GET that found no object: NoSuchKey, any 404, or AccessDenied, which a
 * store answers for a missing key when the identity may not list the bucket.
 */
function readsAsMissing(error: unknown): boolean {
    if (error instanceof NoSuchKey) return true
    const failure = error as {
        name?: string
        $metadata?: { httpStatusCode?: number }
    }
    return (
        failure?.$metadata?.httpStatusCode === 404 ||
        failure?.name === "NotFound" ||
        failure?.name === "AccessDenied"
    )
}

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
export class S3ImageBucket implements PrunableImageBucket {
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

    async get(key: string): Promise<Buffer | null> {
        try {
            const response = await this.client.send(
                new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
            )
            if (!response.Body) return null
            return Buffer.from(await response.Body.transformToByteArray())
        } catch (error) {
            if (readsAsMissing(error)) return null
            throw error
        }
    }

    async delete(keys: readonly string[]): Promise<void> {
        // DeleteObjects takes at most 1,000 keys; a missing key counts as deleted.
        for (let offset = 0; offset < keys.length; offset += 1000) {
            const response = await this.client.send(
                new DeleteObjectsCommand({
                    Bucket: this.options.bucket,
                    Delete: {
                        Objects: keys
                            .slice(offset, offset + 1000)
                            .map((Key) => ({ Key })),
                        Quiet: true,
                    },
                }),
            )
            const failed = response.Errors ?? []
            if (failed.length > 0)
                throw new Error(
                    `Could not delete ${failed.length} image objects: ${failed[0]?.Key} ${failed[0]?.Code}`,
                )
        }
    }

    close(): void {
        this.client.destroy()
    }
}
