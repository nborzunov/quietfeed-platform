import type { PrunableImageBucket } from "../../application/images/imageArchive.js"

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
