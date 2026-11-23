import type {
    ImageArchiveQueue,
    ImageBucket,
} from "../../application/images/imageArchive.js"

/** In-memory bucket: objects by key with their content type. */
export function memoryImageBucket() {
    const objects = new Map<string, { bytes: Buffer; contentType: string }>()
    const bucket: ImageBucket & { objects: typeof objects; puts: number } = {
        objects,
        puts: 0,
        async put(key, bytes, contentType) {
            bucket.puts += 1
            objects.set(key, { bytes, contentType })
        },
    }
    return bucket
}

/** Records queued URLs; like BullMQ with deterministic ids, a URL is queued once. */
export function memoryImageArchiveQueue() {
    const queued: string[] = []
    const queue: ImageArchiveQueue & { queued: string[]; fail: boolean } = {
        queued,
        fail: false,
        async enqueue(originUrls) {
            if (queue.fail) throw new Error("Redis is down")
            for (const url of originUrls)
                if (!queued.includes(url)) queued.push(url)
        },
    }
    return queue
}
