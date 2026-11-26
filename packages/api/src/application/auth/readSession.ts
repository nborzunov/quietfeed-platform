import type { User } from "../../domain/users/user.js"
import type { AuthDeps } from "./authDeps.js"
import { hashSecret } from "./secrets.js"

type SessionLookupDeps = Pick<AuthDeps, "sessions" | "sessionSecret" | "now">

export async function readSessionUserId(
    token: string | undefined,
    deps: SessionLookupDeps,
): Promise<string | undefined> {
    if (!token) return undefined
    const userId = await deps.sessions.findActiveUserId(
        hashSecret(deps.sessionSecret, token),
        deps.now(),
    )
    return userId ?? undefined
}

export async function readSession(
    token: string | undefined,
    deps: SessionLookupDeps,
): Promise<User | null> {
    if (!token) return null
    return deps.sessions.findActiveUser(
        hashSecret(deps.sessionSecret, token),
        deps.now(),
    )
}
