import { z } from "zod"
import { failure } from "./common.js"

/**
 * The account's own keys, by action id; actions not listed use their default.
 * The catalog of actions and defaults is `domain/shortcuts/shortcutCatalog.ts`.
 */
export const shortcutSettings = z.object({
    custom: z.record(z.string(), z.string()),
})

export type ShortcutSettingsView = z.infer<typeof shortcutSettings>

const shortcutsResponse = z.object({
    ok: z.literal(true),
    shortcuts: shortcutSettings,
})

/** 409 `shortcut-conflict`: `conflictWith` is the action that already uses the key. */
export const shortcutConflict = failure.extend({ conflictWith: z.string() })

const actionParams = z.object({ action: z.string().min(1).max(64) })

export const getShortcutsContract = {
    method: "GET",
    url: "/settings/shortcuts",
    schema: {
        response: { 200: shortcutsResponse, 401: failure },
    },
} as const

/**
 * Gives one action a key ("j", "shift+a", "g n"). 400 `invalid-shortcut` for a
 * malformed key or an action without a shortcut, 400 `shortcut-reserved` for
 * Space, the arrows, Tab, Enter and Escape, 409 `shortcut-conflict` when
 * another action uses the key. Choosing the default again drops the custom key.
 */
export const updateShortcutContract = {
    method: "PUT",
    url: "/settings/shortcuts/:action",
    schema: {
        params: actionParams,
        body: z.object({ binding: z.string().min(1).max(64) }),
        response: {
            200: shortcutsResponse,
            400: failure,
            401: failure,
            409: shortcutConflict,
        },
    },
} as const

/** One action back to its default key, at once (no confirmation). */
export const resetShortcutContract = {
    method: "DELETE",
    url: "/settings/shortcuts/:action",
    schema: {
        params: actionParams,
        response: { 200: shortcutsResponse, 400: failure, 401: failure },
    },
} as const

/** Every action back to its default key; the client confirms first. */
export const resetAllShortcutsContract = {
    method: "DELETE",
    url: "/settings/shortcuts",
    schema: {
        response: { 200: shortcutsResponse, 401: failure },
    },
} as const
