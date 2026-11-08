import type { User } from "../../domain/users/user.js"
import type { AuthDeps } from "./authDeps.js"
import { hashSecret } from "./secrets.js"

export async function readSession(token: string | undefined, deps: AuthDeps): Promise<User | null> {
    if (!token) return null
    const userId = await deps.sessions.findActiveUserId(hashSecret(deps.sessionSecret, token), deps.now())
    if (!userId) return null
    return deps.users.findById(userId)
}
