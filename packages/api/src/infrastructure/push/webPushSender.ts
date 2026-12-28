import { generateRequestDetails } from "web-push"
import type { PushSender } from "../../application/push/pushDelivery.js"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import type { VapidKeys } from "./vapidKeys.js"

/** A push service that has not answered by then is tried again later. */
const TIMEOUT_MS = 10_000

/**
 * Encrypts for the browser and hands the message to its push service (RFC 8030,
 * 8291, 8292). A reader named that address, so `fetch` has to be one that
 * refuses private addresses (`publicFetch`). Only the service's host is ever
 * logged: whoever has the whole address can write to the browser.
 */
export function webPushSender(options: {
    keys: VapidKeys
    fetch: typeof fetch
    log: { warn(details: object, message: string): void }
}): PushSender {
    const { keys, log } = options
    return {
        async send(device, payload, { keepForMs }) {
            const service = new URL(device.endpoint).hostname
            const request = generateRequestDetails(
                { endpoint: device.endpoint, keys: device.keys },
                payload,
                {
                    vapidDetails: keys,
                    TTL: Math.ceil(keepForMs / 1000),
                    contentEncoding: "aes128gcm",
                    urgency: "normal",
                },
            )
            const headers = new Headers()
            for (const [name, value] of Object.entries(request.headers))
                // fetch writes the length itself.
                if (name.toLowerCase() !== "content-length")
                    headers.set(name, String(value))
            let response: Response
            try {
                response = await options.fetch(device.endpoint, {
                    method: request.method,
                    headers,
                    body: new Uint8Array(request.body),
                    redirect: "manual",
                    signal: AbortSignal.timeout(TIMEOUT_MS),
                })
            } catch (error) {
                if (!(error instanceof InvalidRawRssLink)) throw error
                log.warn({ service }, "push address is not public")
                return "refused"
            }
            await response.body?.cancel()
            const { status } = response
            if (response.ok) return "sent"
            if (status === 404 || status === 410) return "gone"
            if (status === 429 || status >= 500)
                throw new Error(`Push service ${service} answered ${status}`)
            log.warn({ service, status }, "push refused")
            return "refused"
        },
    }
}
