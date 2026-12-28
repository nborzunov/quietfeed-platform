import type { VideoLengths } from "../../application/sources/videoLengths.js"
import { isoLength } from "../../domain/posts/postLength.js"
import { YOUTUBE_API_BASE } from "./youtubeOlderPosts.js"

/** The most videos the Data API answers for at once, for one quota unit. */
const BATCH = 50
const TIMEOUT_MS = 5_000
/** After a refusal (a used-up quota, a bad key) nothing is asked for this long. */
const REFUSED_MS = 60 * 60 * 1000

type VideoList = {
    items?: { id?: string; contentDetails?: { duration?: string } }[]
}

/**
 * Video lengths from the YouTube Data API. They are extra: without a key, with
 * its quota used up or during an outage, videos simply have none, and refreshes
 * go on. A live or announced video has none yet.
 */
export function youtubeLengths({
    apiKey,
    fetchApi = fetch,
    log,
    now = Date.now,
}: {
    apiKey: string | undefined
    fetchApi?: typeof fetch
    log: { warn(details: object, message: string): void }
    now?: () => number
}): VideoLengths {
    let restUntil = 0

    async function ask(videoIds: readonly string[]): Promise<VideoList | null> {
        const url = new URL(`${YOUTUBE_API_BASE}/videos`)
        url.searchParams.set("part", "contentDetails")
        url.searchParams.set("id", videoIds.join(","))
        url.searchParams.set("maxResults", String(BATCH))
        url.searchParams.set("key", apiKey!)
        try {
            const response = await fetchApi(url, {
                headers: { accept: "application/json" },
                signal: AbortSignal.timeout(TIMEOUT_MS),
            })
            if (response.ok) return (await response.json()) as VideoList
            await response.body?.cancel()
            restUntil = now() + REFUSED_MS
            log.warn({ status: response.status }, "video lengths refused")
        } catch {
            // The error may name the address, which holds the key.
            log.warn({}, "video lengths not answered")
        }
        return null
    }

    return {
        async of(videoIds) {
            const lengths = new Map<string, number>()
            if (!apiKey) return lengths
            for (let at = 0; at < videoIds.length; at += BATCH) {
                if (now() < restUntil) break
                const answer = await ask(videoIds.slice(at, at + BATCH))
                if (!answer) break
                for (const { id, contentDetails } of answer.items ?? []) {
                    const length = isoLength(contentDetails?.duration ?? "")
                    if (id && length) lengths.set(id, length)
                }
            }
            return lengths
        },
    }
}
