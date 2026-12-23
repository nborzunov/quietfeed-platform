import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { pruneImageArchive } from "../../application/images/pruneImageArchive.js"
import type { Config } from "../config/configPlugin.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import { poolConfig } from "../db/poolConfig.js"
import * as schema from "../db/schema.js"
import { PostgresImageAssetRepository } from "./postgresImageAssetRepository.js"
import { S3ImageBucket } from "./s3ImageBucket.js"

type PruneConfig = Pick<
    Config,
    | "DATABASE_URL"
    | "IMAGE_BUCKET"
    | "IMAGE_BUCKET_REGION"
    | "IMAGE_BUCKET_ENDPOINT"
    | "IMAGE_BUCKET_ACCESS_KEY_ID"
    | "IMAGE_BUCKET_SECRET_ACCESS_KEY"
    | "IMAGE_BUCKET_FORCE_PATH_STYLE"
>

/**
 * `pnpm --filter api images:prune`: the one-off cleanup of archives stored
 * before #80 (`pruneImageArchive`). Without IMAGE_BUCKET there is no object
 * storage and nothing to delete, so it stops before connecting to anything.
 */
export async function pruneImagesCommand(
    config: PruneConfig,
    print: (line: string) => void,
): Promise<"off" | { folded: number; deleted: number }> {
    if (!config.IMAGE_BUCKET) {
        print(
            "Object storage is off (IMAGE_BUCKET is not set): nothing to prune.",
        )
        return "off"
    }
    const pool = new Pool({
        connectionString: config.DATABASE_URL,
        ...poolConfig,
    })
    const bucket = new S3ImageBucket({
        bucket: config.IMAGE_BUCKET,
        region: config.IMAGE_BUCKET_REGION,
        endpoint: config.IMAGE_BUCKET_ENDPOINT,
        accessKeyId: config.IMAGE_BUCKET_ACCESS_KEY_ID,
        secretAccessKey: config.IMAGE_BUCKET_SECRET_ACCESS_KEY,
        forcePathStyle: config.IMAGE_BUCKET_FORCE_PATH_STYLE === "true",
    })
    try {
        const handle = new DatabaseHandle(drizzle(pool, { schema }), pool)
        const result = await pruneImageArchive({
            imageAssets: new PostgresImageAssetRepository(handle),
            bucket,
            now: () => new Date(),
        })
        print(
            `Folded duplicate copies of ${result.folded} images; deleted ${result.deleted} objects.`,
        )
        return result
    } finally {
        bucket.close()
        await pool.end()
    }
}
