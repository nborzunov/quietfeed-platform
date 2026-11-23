import { normalizeEmail, type User } from "../users/user.js"

/** Bump when an existing export section changes shape; adding a section does not. */
export const ACCOUNT_EXPORT_FORMAT_VERSION = 1

export type AccountExportSections = Record<string, unknown[]>

export type AccountExport = {
    formatVersion: number
    exportedAt: string
    sections: AccountExportSections
}

export class ErasureNotConfirmed extends Error {
    constructor() {
        super("Type your account email to confirm deletion")
    }
}

/** Erasure is irreversible, so the owner must retype their own email. */
export function confirmErasure(user: User, confirmation: string): void {
    let typed: string
    try {
        typed = normalizeEmail(confirmation)
    } catch {
        throw new ErasureNotConfirmed()
    }
    if (typed !== user.email) throw new ErasureNotConfirmed()
}

/**
 * Sources whose every Subscription, current or removed, belongs to this user.
 * They reveal only this user's reading, so erasure removes them with their Posts.
 */
export function exclusiveSourceLinks(
    userId: string,
    subscriptions: { userId: string; rssLink: string }[],
): string[] {
    const shared = new Set<string>()
    const own = new Set<string>()
    for (const subscription of subscriptions) {
        if (subscription.userId === userId) {
            own.add(subscription.rssLink)
            continue
        }
        shared.add(subscription.rssLink)
    }
    return [...own].filter((rssLink) => !shared.has(rssLink))
}
