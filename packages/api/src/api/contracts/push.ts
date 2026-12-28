import { z } from "zod"
import { failure, isoDateTime } from "./common.js"

/** A browser that receives this account's push notifications. */
export const pushDevice = z.object({
    deviceId: z.string(),
    /** Its push address: the browser recognises itself by it. */
    endpoint: z.string(),
    /** From the User-Agent, for example "Firefox" and "Android"; null when unknown. */
    browser: z.string().nullable(),
    os: z.string().nullable(),
    createdAt: isoDateTime,
})

export type PushDeviceView = z.infer<typeof pushDevice>

/** The browsers registered for Push, newest first. */
export const listPushDevicesContract = {
    method: "GET",
    url: "/push/devices",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                /** The server's VAPID public key a browser subscribes with; null when Push is off here. */
                publicKey: z.string().nullable(),
                devices: z.array(pushDevice),
                /**
                 * Browsers whose push service gave up on their address, when
                 * there are any. A browser that finds its last address here
                 * registers its new one; in neither list, its reader removed it.
                 */
                gone: z
                    .array(pushDevice.pick({ deviceId: true, endpoint: true }))
                    .optional(),
            }),
            401: failure,
        },
    },
} as const

/**
 * Registers the calling browser with what its `PushSubscription` holds. Again
 * for a known endpoint updates it, also when it was another account's. 400
 * `invalid-push-device`; 404 when Push is off on this server.
 */
export const registerPushDeviceContract = {
    method: "PUT",
    url: "/push/devices",
    schema: {
        body: z.object({
            endpoint: z.string().min(1),
            keys: z.object({ p256dh: z.string(), auth: z.string() }),
        }),
        response: {
            200: z.object({ ok: z.literal(true), device: pushDevice }),
            400: failure,
            401: failure,
            404: failure,
        },
    },
} as const

/** Idempotent: a browser that is already gone answers the same. */
export const removePushDeviceContract = {
    method: "DELETE",
    url: "/push/devices/:deviceId",
    schema: {
        params: z.object({ deviceId: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true) }), 401: failure },
    },
} as const
