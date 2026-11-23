import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import {
    CreateBucketCommand,
    PutBucketPolicyCommand,
    S3Client,
} from "@aws-sdk/client-s3"
import { freePort } from "./redisContainer.js"

/* Disposable MinIO in Docker for the bucket integration test; skips without Docker. */

// MinIO no longer publishes images; pgsty builds the community fork.
const IMAGE = "pgsty/minio:RELEASE.2026-08-04T00-00-00Z"
export const MINIO_USER = "media-crawler-test"
export const MINIO_PASSWORD = "media-crawler-test-secret"

export interface MinioContainer {
    endpoint: string
    /** Creates a bucket whose objects anyone may read, like the compose setup. */
    createPublicBucket(name: string): Promise<void>
    remove(): void
}

export async function startMinioContainer(): Promise<MinioContainer> {
    const name = `media-crawler-test-minio-${randomUUID().slice(0, 8)}`
    const port = await freePort()
    const run = spawnSync(
        "docker",
        [
            "run",
            "-d",
            "--name",
            name,
            "-p",
            `127.0.0.1:${port}:9000`,
            "-e",
            `MINIO_ROOT_USER=${MINIO_USER}`,
            "-e",
            `MINIO_ROOT_PASSWORD=${MINIO_PASSWORD}`,
            IMAGE,
            "server",
            "/data",
        ],
        { encoding: "utf8", timeout: 300_000 },
    )
    if (run.status !== 0)
        throw new Error(`Could not start MinIO: ${run.stderr}`)
    const endpoint = `http://127.0.0.1:${port}`
    const remove = () => {
        spawnSync("docker", ["rm", "-f", "-v", name], { timeout: 60_000 })
    }
    try {
        for (let attempt = 0; ; attempt += 1) {
            const live = await fetch(`${endpoint}/minio/health/live`).catch(
                () => undefined,
            )
            if (live?.ok) break
            if (attempt > 200) throw new Error("MinIO did not become ready")
            await sleep(100)
        }
    } catch (error) {
        remove()
        throw error
    }

    return {
        endpoint,
        async createPublicBucket(bucket) {
            const client = new S3Client({
                region: "us-east-1",
                endpoint,
                forcePathStyle: true,
                credentials: {
                    accessKeyId: MINIO_USER,
                    secretAccessKey: MINIO_PASSWORD,
                },
            })
            await client.send(new CreateBucketCommand({ Bucket: bucket }))
            await client.send(
                new PutBucketPolicyCommand({
                    Bucket: bucket,
                    Policy: JSON.stringify({
                        Version: "2012-10-17",
                        Statement: [
                            {
                                Effect: "Allow",
                                Principal: { AWS: ["*"] },
                                Action: ["s3:GetObject"],
                                Resource: [`arn:aws:s3:::${bucket}/*`],
                            },
                        ],
                    }),
                }),
            )
            client.destroy()
        },
        remove,
    }
}
