import type { AuthDeps } from "./authDeps.js"
import { hashSecret } from "./secrets.js"

export async function revokeSession(token: string | undefined, deps: AuthDeps): Promise<void> {
    if (!token) return
    await deps.sessions.delete(hashSecret(deps.sessionSecret, token))
}
