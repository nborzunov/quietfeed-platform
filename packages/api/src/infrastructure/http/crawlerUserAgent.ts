/** The crawler protocol version and the service page with operator contact details. */
export function crawlerUserAgent(webOrigin = "http://localhost:5173"): string {
    return `MediaCrawler/1.0 (+${new URL("/privacy", webOrigin).href})`
}
