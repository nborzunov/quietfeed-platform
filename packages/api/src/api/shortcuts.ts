import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyReply } from "fastify"
import {
    changeShortcut,
    getShortcuts,
    resetAllShortcuts,
    resetShortcut,
    type ShortcutDeps,
} from "../application/settings/shortcutSettings.js"
import {
    ShortcutRefused,
    type ShortcutSettings,
} from "../domain/shortcuts/shortcutSettings.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"
import {
    getShortcutsContract,
    resetAllShortcutsContract,
    resetShortcutContract,
    updateShortcutContract,
    type ShortcutSettingsView,
} from "./contracts/index.js"

export interface ShortcutRouteOptions {
    deps: ShortcutDeps
    sessionUserId: SessionUserId
}

function view(settings: ShortcutSettings): {
    ok: true
    shortcuts: ShortcutSettingsView
} {
    const custom: Record<string, string> = {}
    for (const [id, binding] of Object.entries(settings.custom))
        if (binding !== undefined) custom[id] = binding
    return { ok: true, shortcuts: { custom } }
}

function refused(reply: FastifyReply, error: ShortcutRefused) {
    if (error.reason === "conflict")
        return reply.code(409).send({
            error: "shortcut-conflict",
            message: error.message,
            conflictWith: error.conflictWith ?? "",
        })
    if (error.reason === "reserved")
        return reply.code(400).send({
            error: "shortcut-reserved",
            message: error.message,
        })
    return reply.code(400).send({
        error: "invalid-shortcut",
        message: error.message,
    })
}

/** Settings → Shortcuts: the account's own keys, saved per change. */
export function shortcutRoutes(
    options: ShortcutRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...getShortcutsContract,
            handler: async (request) =>
                view(await getShortcuts(signedInUserId(request), deps)),
        })

        app.route({
            ...updateShortcutContract,
            handler: async (request, reply) => {
                try {
                    return view(
                        await changeShortcut(
                            {
                                userId: signedInUserId(request),
                                actionId: request.params.action,
                                binding: request.body.binding,
                            },
                            deps,
                        ),
                    )
                } catch (error) {
                    if (!(error instanceof ShortcutRefused)) throw error
                    return refused(reply, error)
                }
            },
        })

        app.route({
            ...resetShortcutContract,
            handler: async (request, reply) => {
                try {
                    return view(
                        await resetShortcut(
                            {
                                userId: signedInUserId(request),
                                actionId: request.params.action,
                            },
                            deps,
                        ),
                    )
                } catch (error) {
                    if (!(error instanceof ShortcutRefused)) throw error
                    return refused(reply, error)
                }
            },
        })

        app.route({
            ...resetAllShortcutsContract,
            handler: async (request) =>
                view(await resetAllShortcuts(signedInUserId(request), deps)),
        })
    }
}
