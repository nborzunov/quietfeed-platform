import type { ShortcutSettings } from "../../domain/shortcuts/shortcutSettings.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import { MissingUser } from "../../domain/users/user.js"

export interface ShortcutDeps {
    shortcuts: ShortcutSettingsRepository
}

/** Every user row carries shortcut settings, so none means the account is gone. */
async function load(
    userId: string,
    deps: ShortcutDeps,
): Promise<ShortcutSettings> {
    const settings = await deps.shortcuts.find(userId)
    if (!settings) throw new MissingUser(userId)
    return settings
}

async function change(
    userId: string,
    deps: ShortcutDeps,
    apply: (settings: ShortcutSettings) => ShortcutSettings,
): Promise<ShortcutSettings> {
    const next = apply(await load(userId, deps))
    if (!(await deps.shortcuts.save(next))) throw new MissingUser(userId)
    return next
}

export function getShortcuts(userId: string, deps: ShortcutDeps) {
    return load(userId, deps)
}

/** Throws `ShortcutRefused` for a malformed, reserved or used key. */
export function changeShortcut(
    input: { userId: string; actionId: string; binding: string },
    deps: ShortcutDeps,
) {
    return change(input.userId, deps, (settings) =>
        settings.change(input.actionId, input.binding),
    )
}

/** Throws `ShortcutRefused` for an action without a shortcut. */
export function resetShortcut(
    input: { userId: string; actionId: string },
    deps: ShortcutDeps,
) {
    return change(input.userId, deps, (settings) =>
        settings.reset(input.actionId),
    )
}

export function resetAllShortcuts(userId: string, deps: ShortcutDeps) {
    return change(userId, deps, (settings) => settings.resetAll())
}
