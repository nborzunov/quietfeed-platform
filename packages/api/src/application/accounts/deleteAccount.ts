import { confirmErasure } from "../../domain/accounts/account.js"
import type { User } from "../../domain/users/user.js"
import type { AccountDeps, AccountLog } from "./accountDeps.js"

/**
 * Immediate, irreversible erasure (ADR 0002). The notice is sent only after the
 * erasure commits, and a failed notice never restores the account.
 */
export async function deleteAccount(
    input: { user: User; confirmation: string },
    deps: Pick<AccountDeps, "accountData" | "mailer" | "transaction">,
    log: AccountLog,
): Promise<void> {
    confirmErasure(input.user, input.confirmation)
    await deps.transaction(() => deps.accountData.erase(input.user))
    log.info({ userId: input.user.id }, "account erased")
    try {
        await deps.mailer.sendAccountDeleted(input.user.email)
    } catch (err) {
        log.error(
            { userId: input.user.id, err },
            "account deletion notice failed",
        )
    }
}
