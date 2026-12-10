import type {
    ImageArchiveQueue,
    PrunableImageBucket,
} from "../../application/images/imageArchive.js"
import type { ImageUse } from "../../domain/images/imageSizes.js"

/** In-memory bucket: objects by key with their content type. */
export function memoryImageBucket() {
    const objects = new Map<string, { bytes: Buffer; contentType: string }>()
    const bucket: PrunableImageBucket & {
        objects: typeof objects
        puts: number
    } = {
        objects,
        puts: 0,
        async put(key, bytes, contentType) {
            bucket.puts += 1
            objects.set(key, { bytes, contentType })
        },
        async get(key) {
            return objects.get(key)?.bytes ?? null
        },
        async delete(keys) {
            for (const key of keys) objects.delete(key)
        },
    }
    return bucket
}

/** Records queued URLs; like BullMQ with deterministic ids, a URL is queued once. */
export function memoryImageArchiveQueue() {
    const queued: string[] = []
    /** The URLs queued at low priority. */
    const low: string[] = []
    /** The uses each queued URL was asked for (undefined: unknown). */
    const uses = new Map<string, readonly ImageUse[] | undefined>()
    const queue: ImageArchiveQueue & {
        queued: string[]
        low: string[]
        uses: typeof uses
        fail: boolean
    } = {
        queued,
        low,
        uses,
        fail: false,
        async enqueue(originUrls, options) {
            if (queue.fail) throw new Error("Redis is down")
            for (const url of originUrls) {
                if (queued.includes(url)) continue
                queued.push(url)
                uses.set(url, options?.uses?.get(url))
                if (options?.priority === "low") low.push(url)
            }
        },
    }
    return queue
}
