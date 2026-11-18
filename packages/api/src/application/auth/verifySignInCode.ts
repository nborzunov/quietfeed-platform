import { User, InvalidEmail, normalizeEmail } from "../../domain/users/user.js"
import { issueSession, SignInChallenge } from "../../domain/auth/signIn.js"
import type { AuthDeps } from "./authDeps.js"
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
    return deps.transaction(async () => {
        const now = deps.now()
        const pending = await deps.signInCodes.latest(email)
        if (!pending) return { error: "invalid-code" }
        const decision = new SignInChallenge(pending).verify(
            input.code,
            secretsMatch(pending.codeHash, hashSecret(deps.sessionSecret, input.code)),
            now,
        )
        if (decision === "reject") return { error: "invalid-code" }
        if (decision === "record-failed-attempt") {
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
        await deps.sessions.insert(issueSession({
            tokenHash: hashSecret(deps.sessionSecret, token),
            userId: user.id,
        }, now))
        return { id: user.id, email: user.email, token }
    })
}
