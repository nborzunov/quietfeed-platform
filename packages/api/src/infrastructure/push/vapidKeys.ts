import { createECDH } from "node:crypto"
import { getVapidHeaders } from "web-push"
import type { Config } from "../config/configPlugin.js"

/**
 * VAPID identifies this server to the browsers' push services: a key pair and
 * a contact address they can write to about problems.
 */
export type VapidKeys = {
    publicKey: string
    privateKey: string
    subject: string
}

/**
 * The configured keys, or undefined when none are set: then there is no Push
 * channel. Throws at start when only some are set or one is malformed, instead
 * of failing at every push.
 */
export function vapidKeys(
    config: Pick<
        Config,
        "VAPID_PUBLIC_KEY" | "VAPID_PRIVATE_KEY" | "VAPID_SUBJECT"
    >,
): VapidKeys | undefined {
    const publicKey = config.VAPID_PUBLIC_KEY?.trim()
    const privateKey = config.VAPID_PRIVATE_KEY?.trim()
    const subject = config.VAPID_SUBJECT?.trim()
    if (!publicKey && !privateKey && !subject) return undefined
    if (!publicKey || !privateKey || !subject)
        throw new Error(
            "Push needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together",
        )
    try {
        getVapidHeaders(
            "https://push.example",
            subject,
            publicKey,
            privateKey,
            "aes128gcm",
        )
        // Push services refuse every message signed with another pair's key.
        const pair = createECDH("prime256v1")
        pair.setPrivateKey(privateKey, "base64url")
        if (pair.getPublicKey("base64url") !== publicKey)
            throw new Error("The keys are not a pair")
    } catch {
        // The library's message may quote the value.
        throw new Error(
            "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT is malformed, or the keys are not one pair",
        )
    }
    return { publicKey, privateKey, subject }
}
