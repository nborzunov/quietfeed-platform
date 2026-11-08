import { InvalidEmail, normalizeEmail } from "../../domain/users/user.js"
import type { AuthDeps } from "./authDeps.js"
import { CODE_TTL_MS, RESEND_AFTER_MS } from "./policy.js"
import { hashSecret, sixDigitCode } from "./secrets.js"

export type RequestSignInCodeResult =
    | { ok: true }
    | { error: "invalid-email" }
    | { error: "too-soon"; retryAfterSeconds: number }
    | { error: "mail-failed"; cause: unknown }

export async function requestSignInCode(emailInput: string, deps: AuthDeps): Promise<RequestSignInCodeResult> {
    let email: string
    try {
        email = normalizeEmail(emailInput)
    } catch (error) {
        if (error instanceof InvalidEmail) return { error: "invalid-email" }
        throw error
    }

    const now = deps.now()
    const latest = await deps.signInCodes.latest(email)
    if (latest) {
        const elapsed = now.getTime() - latest.createdAt.getTime()
        if (elapsed < RESEND_AFTER_MS) {
            return {
                error: "too-soon",
                retryAfterSeconds: Math.max(1, Math.ceil((RESEND_AFTER_MS - elapsed) / 1000)),
            }
        }
    }

    const code = sixDigitCode()
    const id = crypto.randomUUID()
    await deps.transaction(async () => {
        await deps.signInCodes.invalidateUnused(email, now)
        await deps.signInCodes.insert({
            id,
            email,
            codeHash: hashSecret(deps.sessionSecret, code),
            expiresAt: new Date(now.getTime() + CODE_TTL_MS),
            attempts: 0,
            createdAt: now,
            usedAt: null,
        })
    })

    try {
        await deps.mailer.sendSignInCode(email, code)
    } catch (cause) {
        await deps.signInCodes.delete(id)
        return { error: "mail-failed", cause }
    }

    return { ok: true }
}
