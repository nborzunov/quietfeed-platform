import type { ShortsCheck } from "../../application/sources/tellShorts.js"

const TIMEOUT_MS = 3_000

/**
 * Asks for the video under YouTube's Shorts address: a Short answers there, and
 * any other video redirects to its watch page. Everything else (an outage, a
 * removed video, a consent page) says nothing about the format.
 */
export function youtubeShorts(fetchSource: typeof fetch): ShortsCheck {
    return {
        async isShort(videoId) {
            try {
                const response = await fetchSource(
                    `https://www.youtube.com/shorts/${videoId}`,
                    {
                        method: "HEAD",
                        redirect: "manual",
                        // Optional cookies declined: in the EU YouTube otherwise
                        // sends every request to its consent page.
                        headers: { cookie: "SOCS=CAI" },
                        signal: AbortSignal.timeout(TIMEOUT_MS),
                    },
                )
                await response.body?.cancel()
                if (response.status === 200) return true
                const location = response.headers.get("location")
                if (!location) return undefined
                const { hostname, pathname } = new URL(
                    location,
                    "https://www.youtube.com",
                )
                return hostname === "www.youtube.com" && pathname === "/watch"
                    ? false
                    : undefined
            } catch {
                return undefined
            }
        },
    }
}
