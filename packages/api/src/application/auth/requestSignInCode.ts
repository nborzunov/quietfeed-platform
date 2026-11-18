import { InvalidEmail, normalizeEmail } from "../../domain/users/user.js"
import { SignInChallenge } from "../../domain/auth/signIn.js"
import type { AuthDeps } from "./authDeps.js"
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
    const retryAfterSeconds = latest ? new SignInChallenge(latest).retryAfterSeconds(now) : 0
    if (retryAfterSeconds > 0) return { error: "too-soon", retryAfterSeconds }

    const code = sixDigitCode()
    const id = crypto.randomUUID()
    await deps.transaction(async () => {
        await deps.signInCodes.invalidateUnused(email, now)
        const challenge = SignInChallenge.issue({
            id,
            email,
            codeHash: hashSecret(deps.sessionSecret, code),
        }, now)
        await deps.signInCodes.insert(challenge.state)
    })

    try {
        await deps.mailer.sendSignInCode(email, code)
    } catch (cause) {
        await deps.signInCodes.delete(id)
        return { error: "mail-failed", cause }
    }

    return { ok: true }
}
