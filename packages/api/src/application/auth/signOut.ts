import type { AuthDeps } from "./authDeps.js"
import { hashSecret } from "./secrets.js"

/**
 * Ends this browser's session and stops its push notifications. The push
 * address goes even when the session is already over: only that browser and its
 * push service know the address, so naming it is proof enough.
 */
export async function signOut(
    input: { token?: string; pushEndpoint?: string },
    deps: Pick<AuthDeps, "sessions" | "sessionSecret" | "pushDevices">,
): Promise<void> {
    if (input.pushEndpoint)
        await deps.pushDevices.deleteByEndpoint(input.pushEndpoint)
    if (input.token)
        await deps.sessions.delete(hashSecret(deps.sessionSecret, input.token))
}
