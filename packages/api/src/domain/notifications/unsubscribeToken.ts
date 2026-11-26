/**
 * Signed, single-purpose unsubscribe links. A token names one action for one user:
 * stop emails from one Source, or stop Digest emails. It never changes the global
 * Email channel. Signing is supplied by the caller (see
 * `application/notifications/unsubscribeTokens.ts`); this module owns the format.
 */

export type UnsubscribePurpose = "source_email" | "digest_email"

export const UNSUBSCRIBE_PURPOSES: readonly UnsubscribePurpose[] = [
    "source_email",
    "digest_email",
]

export type UnsubscribeTarget =
    | { purpose: "source_email"; userId: string; rssLink: string }
    | { purpose: "digest_email"; userId: string }

export const UNSUBSCRIBE_TOKEN_VERSION = 1

/** Signs and checks token bodies; `matches` must compare in constant time. */
export interface TokenSigner {
    sign(body: string): string
    matches(body: string, signature: string): boolean
}

export class InvalidUnsubscribeToken extends Error {
    constructor() {
        super("This unsubscribe link is not valid")
    }
}

type TokenBody = {
    v: number
    p: UnsubscribePurpose
    u: string
    s?: string
    iat: number
}

export function encodeUnsubscribeToken(
    target: UnsubscribeTarget,
    issuedAt: Date,
    signer: TokenSigner,
): string {
    const body: TokenBody = {
        v: UNSUBSCRIBE_TOKEN_VERSION,
        p: target.purpose,
        u: target.userId,
        ...(target.purpose === "source_email" ? { s: target.rssLink } : {}),
        iat: Math.floor(issuedAt.getTime() / 1000),
    }
    const encoded = Buffer.from(JSON.stringify(body)).toString("base64url")
    return `${encoded}.${signer.sign(encoded)}`
}

/** Returns the target of a valid token; throws InvalidUnsubscribeToken otherwise. */
export function decodeUnsubscribeToken(
    token: string,
    signer: TokenSigner,
): UnsubscribeTarget & { issuedAt: Date } {
    const [encoded, signature, extra] = token.split(".")
    if (!encoded || !signature || extra !== undefined)
        throw new InvalidUnsubscribeToken()
    if (!signer.matches(encoded, signature)) throw new InvalidUnsubscribeToken()

    let body: unknown
    try {
        body = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"))
    } catch {
        throw new InvalidUnsubscribeToken()
    }
    if (!isTokenBody(body)) throw new InvalidUnsubscribeToken()

    const issuedAt = new Date(body.iat * 1000)
    if (body.p === "source_email") {
        if (!body.s) throw new InvalidUnsubscribeToken()
        return {
            purpose: "source_email",
            userId: body.u,
            rssLink: body.s,
            issuedAt,
        }
    }
    return { purpose: "digest_email", userId: body.u, issuedAt }
}

function isTokenBody(value: unknown): value is TokenBody {
    if (typeof value !== "object" || value === null) return false
    const body = value as Record<string, unknown>
    if (body.v !== UNSUBSCRIBE_TOKEN_VERSION) return false
    if (!UNSUBSCRIBE_PURPOSES.includes(body.p as UnsubscribePurpose))
        return false
    if (typeof body.u !== "string" || body.u.length === 0) return false
    if (body.s !== undefined && typeof body.s !== "string") return false
    return typeof body.iat === "number" && Number.isInteger(body.iat)
}
