import {
    decodeUnsubscribeToken,
    encodeUnsubscribeToken,
    type TokenSigner,
    type UnsubscribeTarget,
} from "../../domain/notifications/unsubscribeToken.js"
import { hashSecret, secretsMatch } from "../auth/secrets.js"

/** Keeps unsubscribe signatures distinct from every other use of the same secret. */
const PURPOSE = "unsubscribe-token.v1:"

export function hmacTokenSigner(secret: string): TokenSigner {
    const sign = (body: string) => hashSecret(secret, `${PURPOSE}${body}`)
    return {
        sign,
        matches: (body, signature) => secretsMatch(sign(body), signature),
    }
}

/** Signs and verifies unsubscribe links with a server secret (for example SESSION_SECRET). */
export function unsubscribeTokens(secret: string) {
    const signer = hmacTokenSigner(secret)
    return {
        sign: (target: UnsubscribeTarget, issuedAt: Date) =>
            encodeUnsubscribeToken(target, issuedAt, signer),
        verify: (token: string) => decodeUnsubscribeToken(token, signer),
    }
}
