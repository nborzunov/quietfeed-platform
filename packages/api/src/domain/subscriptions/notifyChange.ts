/*
 * The Notify change rule, with no imports: the web client runs this same file to
 * show a change before the API answers (`packages/web/src/lib/notifications/rules.ts`).
 */

/** Per-Subscription Notify choice. In-app delivery is implied whenever `notify` is on. */
export type NotifyPreference = {
    notify: boolean
    /** Saved Email choice; applies only while the global Email channel is on. */
    email: boolean
    /** Saved Push choice; applies only while the global Push channel is on. */
    push: boolean
}

export type NotifyChange = {
    notify?: boolean
    email?: boolean
    push?: boolean
}

/** The global channels, which mask the saved choices. In-app is always on. */
export type NotifyChannels = { email: boolean; push: boolean }

/**
 * Turning Notify on preselects each channel the change does not name with the
 * global channel's current state; other changes never touch a saved choice
 * unless it is given.
 */
export function applyNotifyChange(
    current: NotifyPreference,
    change: NotifyChange,
    channels: NotifyChannels,
): NotifyPreference {
    const notify = change.notify ?? current.notify
    const base = notify && !current.notify ? channels : current
    return {
        notify,
        email: change.email ?? base.email,
        push: change.push ?? base.push,
    }
}
