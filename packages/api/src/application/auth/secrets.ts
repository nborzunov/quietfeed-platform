import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto"

export function hashSecret(secret: string, value: string): string {
    return createHmac("sha256", secret).update(value).digest("hex")
}

export function secretsMatch(left: string, right: string): boolean {
    const a = Buffer.from(left)
    const b = Buffer.from(right)
    if (a.length !== b.length) return false
    return timingSafeEqual(a, b)
}

export function sixDigitCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, "0")
}

export function newSessionToken(): string {
    return randomBytes(32).toString("base64url")
}
