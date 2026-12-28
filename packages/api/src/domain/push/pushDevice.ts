import { isIP } from "node:net"

/** Browsers one account may register; the oldest give way to new ones. */
export const MAX_PUSH_DEVICES = 20

export const MAX_ENDPOINT_LENGTH = 2048

/** The browser gave no usable push address or keys. */
export class InvalidPushDevice extends Error {}

/** What a browser hands over so its push service accepts our messages. */
export type PushKeys = {
    /** The browser's P-256 public key, base64url. */
    p256dh: string
    /** The browser's 16-byte secret, base64url. */
    auth: string
}

/** What the User-Agent says a browser is; null where it says nothing we know. */
export type DeviceNames = { browser: string | null; os: string | null }

/**
 * One browser an account receives push notifications in. Its endpoint is the
 * address a push service gave that browser, so it identifies the browser: when
 * another account turns Push on there, the browser moves to that account.
 */
export class PushDevice {
    readonly id: string
    readonly userId: string
    readonly endpoint: string
    readonly keys: PushKeys
    readonly names: DeviceNames
    readonly createdAt: Date

    constructor(input: {
        id: string
        userId: string
        endpoint: string
        keys: PushKeys
        names: DeviceNames
        createdAt: Date
    }) {
        if (!isPushEndpoint(input.endpoint))
            throw new InvalidPushDevice("Push endpoint is invalid")
        const key = Buffer.from(input.keys.p256dh, "base64url")
        // An uncompressed point: 0x04 and two 32-byte coordinates.
        if (key.length !== 65 || key[0] !== 4)
            throw new InvalidPushDevice("Push key is invalid")
        if (Buffer.from(input.keys.auth, "base64url").length !== 16)
            throw new InvalidPushDevice("Push secret is invalid")
        this.id = input.id
        this.userId = input.userId
        this.endpoint = input.endpoint
        this.keys = { p256dh: input.keys.p256dh, auth: input.keys.auth }
        this.names = input.names
        this.createdAt = input.createdAt
    }
}

/**
 * A reader supplies the endpoint and we send requests to it, so it has to be a
 * named public https address. The sender also checks what the name resolves to.
 */
function isPushEndpoint(value: string): boolean {
    if (value.length > MAX_ENDPOINT_LENGTH || !URL.canParse(value)) return false
    const url = new URL(value)
    const host = url.hostname.replace(/^\[|\]$/g, "")
    return (
        url.protocol === "https:" &&
        url.port === "" &&
        url.username === "" &&
        url.password === "" &&
        isIP(host) === 0 &&
        host.includes(".") &&
        // Reserved (RFC 2606); Chromium hands it out for a subscription that ended.
        !host.endsWith(".invalid")
    )
}

/** The first match wins: Edge, Opera and others also call themselves Chrome and Safari. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
    [/\bEdg(?:A|iOS)?\//, "Edge"],
    [/\b(?:OPR|OPT|OPiOS)\//, "Opera"],
    [/\bSamsungBrowser\//, "Samsung Internet"],
    [/\bYaBrowser\//, "Yandex Browser"],
    [/\bVivaldi\//, "Vivaldi"],
    [/\b(?:Firefox|FxiOS)\//, "Firefox"],
    [/\b(?:Chrome|CriOS|Chromium)\//, "Chrome"],
    [/\bSafari\//, "Safari"],
    // An app on the iPhone's Home Screen runs in Safari without saying so.
    [/\b(?:iPhone|iPad)\b/, "Safari"],
]

const SYSTEMS: readonly (readonly [RegExp, string])[] = [
    [/\biPhone\b/, "iPhone"],
    [/\biPad\b/, "iPad"],
    [/\bAndroid\b/, "Android"],
    [/\bCrOS\b/, "ChromeOS"],
    [/\bWindows\b/, "Windows"],
    [/\bMacintosh\b/, "macOS"],
    [/\bLinux\b/, "Linux"],
]

export function deviceNames(userAgent: string | undefined): DeviceNames {
    const find = (names: typeof BROWSERS) =>
        names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1] ?? null
    return { browser: find(BROWSERS), os: find(SYSTEMS) }
}
