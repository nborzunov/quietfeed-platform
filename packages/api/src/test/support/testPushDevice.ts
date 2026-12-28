import { createECDH, randomBytes, randomUUID } from "node:crypto"
import { PushDevice, type PushKeys } from "../../domain/push/pushDevice.js"

/** Keys as a browser makes them, so payloads can really be encrypted. */
export function browserPushKeys(): PushKeys {
    return {
        p256dh: createECDH("prime256v1").generateKeys("base64url"),
        auth: randomBytes(16).toString("base64url"),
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
        keys: browserPushKeys(),
        names: { browser: "Firefox", os: "Linux" },
        createdAt: new Date("2026-12-01T12:00:00.000Z"),
        ...input,
    })
}
