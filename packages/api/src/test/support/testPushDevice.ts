import {
    createDecipheriv,
    createECDH,
    hkdfSync,
    randomBytes,
    randomUUID,
} from "node:crypto"
import { PushDevice, type PushKeys } from "../../domain/push/pushDevice.js"

/** A browser's side of Web Push: the keys it hands over, and reading a message. */
export function testBrowser() {
    const pair = createECDH("prime256v1")
    const publicKey = pair.generateKeys()
    const secret = randomBytes(16)
    const keys: PushKeys = {
        p256dh: publicKey.toString("base64url"),
        auth: secret.toString("base64url"),
    }
    return {
        keys,
        /** Decrypts an `aes128gcm` body of one record (RFC 8188 and 8291). */
        read(body: Uint8Array): unknown {
            const bytes = Buffer.from(body)
            const salt = bytes.subarray(0, 16)
            const senderKey = bytes.subarray(21, 21 + bytes[20]!)
            const record = bytes.subarray(21 + bytes[20]!)
            const hkdf = (
                key: Uint8Array,
                salt: Uint8Array,
                info: Uint8Array | string,
                length: number,
            ) => Buffer.from(hkdfSync("sha256", key, salt, info, length))
            const input = hkdf(
                pair.computeSecret(senderKey),
                secret,
                Buffer.concat([
                    Buffer.from("WebPush: info\0"),
                    publicKey,
                    senderKey,
                ]),
                32,
            )
            const decipher = createDecipheriv(
                "aes-128-gcm",
                hkdf(input, salt, "Content-Encoding: aes128gcm\0", 16),
                hkdf(input, salt, "Content-Encoding: nonce\0", 12),
            )
            decipher.setAuthTag(record.subarray(-16))
            const text = Buffer.concat([
                decipher.update(record.subarray(0, -16)),
                decipher.final(),
            ])
            // The text ends with the byte 2, then zeros.
            return JSON.parse(
                text.subarray(0, text.lastIndexOf(2)).toString("utf8"),
            )
        },
    }
}

export function testPushDevice(
    input: Partial<ConstructorParameters<typeof PushDevice>[0]> & {
        userId: string
    },
): PushDevice {
    const id = input.id ?? randomUUID()
    return new PushDevice({
        id,
        endpoint: `https://push.example.com/${id}`,
        keys: testBrowser().keys,
        names: { browser: "Firefox", os: "Linux" },
        createdAt: new Date("2026-12-01T12:00:00.000Z"),
        ...input,
    })
}
