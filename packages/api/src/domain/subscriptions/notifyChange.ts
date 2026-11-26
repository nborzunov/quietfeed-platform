/*
 * The Notify change rule, with no imports: the web client runs this same file to
 * show a change before the API answers (`packages/web/src/lib/notifications/rules.ts`).
 */

/** Per-Subscription Notify choice. In-app delivery is implied whenever `notify` is on. */
export type NotifyPreference = {
    notify: boolean
    /** Saved Email choice; applies only while the global Email channel is on. */
    email: boolean
}

export type NotifyChange = { notify?: boolean; email?: boolean }

/**
 * Turning Notify on without an explicit Email choice preselects the global Email
 * channel's current state; other changes never touch the saved Email choice
 * unless it is given.
 */
export function applyNotifyChange(
    current: NotifyPreference,
    change: NotifyChange,
    globalEmailEnabled: boolean,
): NotifyPreference {
    const notify = change.notify ?? current.notify
    let email = change.email ?? current.email
    if (change.email === undefined && notify && !current.notify)
        email = globalEmailEnabled
    return { notify, email }
}
