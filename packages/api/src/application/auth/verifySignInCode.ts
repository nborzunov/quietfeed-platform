import { User, InvalidEmail, normalizeEmail } from "../../domain/users/user.js"
import type { AuthDeps } from "./authDeps.js"
import { MAX_ATTEMPTS, SESSION_TTL_MS } from "./policy.js"
import { hashSecret, newSessionToken, secretsMatch } from "./secrets.js"

export type VerifySignInCodeResult =
    | { id: string; email: string; token: string }
    | { error: "invalid-email" }
    | { error: "invalid-code" }

export async function verifySignInCode(
    input: { email: string; code: string },
    deps: AuthDeps,
): Promise<VerifySignInCodeResult> {
    let email: string
    try {
        email = normalizeEmail(input.email)
    } catch (error) {
        if (error instanceof InvalidEmail) return { error: "invalid-email" }
        throw error
    }
    if (!/^\d{6}$/.test(input.code)) return { error: "invalid-code" }

    return deps.transaction(async () => {
        const now = deps.now()
        const pending = await deps.signInCodes.latest(email)
        if (!pending || pending.usedAt || pending.attempts >= MAX_ATTEMPTS || pending.expiresAt.getTime() <= now.getTime()) {
            return { error: "invalid-code" }
        }
        if (!secretsMatch(pending.codeHash, hashSecret(deps.sessionSecret, input.code))) {
            await deps.signInCodes.incrementAttempts(pending.id)
            return { error: "invalid-code" }
        }
        const used = await deps.signInCodes.markUsed(pending.id, now)
        if (!used) return { error: "invalid-code" }

        let user = await deps.users.findByEmail(email)
        if (!user) {
            user = new User({
                id: crypto.randomUUID(),
                email,
                createdAt: now,
            })
            await deps.users.save(user)
        }

        const token = newSessionToken()
        await deps.sessions.insert({
            tokenHash: hashSecret(deps.sessionSecret, token),
            userId: user.id,
            expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
        })
        return { id: user.id, email: user.email, token }
    })
}
