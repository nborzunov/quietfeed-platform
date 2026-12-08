/**
 * Records the Web API responses the Spotify tests replay:
 * `SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… [SPOTIFY_MARKET=US] tsx src/infrastructure/spotify/recordResponses.ts <show id>`.
 * Writes show.json and the first two episode pages into ./responses. The
 * credentials and the access token are never written: token.json keeps its
 * placeholder token.
 */
import { writeFile } from "node:fs/promises"
import {
    SPOTIFY_API_BASE,
    SPOTIFY_PAGE_SIZE,
    SPOTIFY_TOKEN_URL,
} from "./spotifyApi.js"

const clientId = process.env.SPOTIFY_CLIENT_ID
const clientSecret = process.env.SPOTIFY_CLIENT_SECRET
const market = process.env.SPOTIFY_MARKET ?? "US"
const showId = process.argv[2]
if (!clientId || !clientSecret || !showId) {
    console.error(
        "Usage: SPOTIFY_CLIENT_ID=… SPOTIFY_CLIENT_SECRET=… recordResponses.ts <show id>",
    )
    process.exit(1)
}

const tokenResponse = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
})
if (!tokenResponse.ok) throw new Error(`token: ${tokenResponse.status}`)
const { access_token: token } = (await tokenResponse.json()) as {
    access_token: string
}

async function get(path: string, query: Record<string, string> = {}) {
    const url = new URL(`${SPOTIFY_API_BASE}/${path}`)
    for (const [name, value] of Object.entries({ ...query, market }))
        url.searchParams.set(name, value)
    const response = await fetch(url, {
        headers: { authorization: `Bearer ${token}` },
    })
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    return (await response.json()) as Record<string, unknown>
}

async function save(name: string, body: unknown) {
    const path = new URL(`./responses/${name}`, import.meta.url)
    await writeFile(path, `${JSON.stringify(body, null, 2)}\n`)
    console.log(`wrote ${name}`)
}

await save("show.json", await get(`shows/${showId}`))
const page = (offset: number) =>
    get(`shows/${showId}/episodes`, {
        limit: String(SPOTIFY_PAGE_SIZE),
        offset: String(offset),
    })
const first = await page(0)
await save("episodes-page-1.json", first)
if (first.next)
    await save("episodes-page-2.json", await page(SPOTIFY_PAGE_SIZE))
