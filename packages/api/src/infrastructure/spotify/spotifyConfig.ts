import { SpotifyApi } from "./spotifyApi.js"

export interface SpotifySettings {
    SPOTIFY_CLIENT_ID?: string
    SPOTIFY_CLIENT_SECRET?: string
    SPOTIFY_MARKET: string
}

/**
 * The Web API with the owner's Spotify app, or undefined when the client ID
 * and secret are not both set: shows are then polled from their web page.
 */
export function spotifyApiFromConfig(
    settings: SpotifySettings,
    log: { warn(message: string): void; error(message: string): void },
    fetchApi?: typeof fetch,
): SpotifyApi | undefined {
    const { SPOTIFY_CLIENT_ID: clientId, SPOTIFY_CLIENT_SECRET: clientSecret } =
        settings
    if (!clientId || !clientSecret) {
        if (clientId || clientSecret)
            log.warn(
                "Only one of SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET is set: the Spotify Web API is not used",
            )
        return undefined
    }
    return new SpotifyApi(
        { clientId, clientSecret, market: settings.SPOTIFY_MARKET },
        fetchApi,
        undefined,
        log,
    )
}
