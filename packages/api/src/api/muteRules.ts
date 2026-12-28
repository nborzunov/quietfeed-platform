import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import {
    createMuteRule,
    deleteMuteRule,
    editMuteRule,
    listMuteRules,
    setHideShorts,
    unmutePost,
    type MuteRuleDeps,
} from "../application/muting/muteRules.js"
import type { ListedMuteRule } from "../domain/muting/muteRuleRepository.js"
import {
    createMuteRuleContract,
    deleteMuteRuleContract,
    editMuteRuleContract,
    hideShortsContract,
    listMuteRulesContract,
    unmutePostContract,
    type MuteRuleView,
} from "./contracts/index.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"

export interface MuteRuleRouteOptions {
    deps: MuteRuleDeps
    sessionUserId: SessionUserId
}

function view(listed: ListedMuteRule, now: Date): MuteRuleView {
    const { rule, mutedCount, scopeName } = listed
    return {
        id: rule.id,
        phrase: rule.phrase,
        field: rule.field,
        scope: rule.scope,
        ...(scopeName ? { scopeName } : {}),
        ...(rule.expiresAt ? { expiresAt: rule.expiresAt.toISOString() } : {}),
        expired: !rule.isActive(now),
        mutedCount,
    }
}

/** Mute rules and Hide Shorts (contracts in `contracts/muteRules.ts`). */
export function muteRuleRoutes(
    options: MuteRuleRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...listMuteRulesContract,
            handler: async (request) => {
                const rules = await listMuteRules(signedInUserId(request), deps)
                const now = deps.now()
                return {
                    ok: true as const,
                    rules: rules.map((rule) => view(rule, now)),
                }
            },
        })

        app.route({
            ...createMuteRuleContract,
            handler: async (request) => {
                const { ruleId, muted } = await createMuteRule(
                    { userId: signedInUserId(request), ...request.body },
                    deps,
                )
                return { ok: true as const, ruleId, ...muted }
            },
        })

        app.route({
            ...editMuteRuleContract,
            handler: async (request) => {
                await editMuteRule(
                    {
                        userId: signedInUserId(request),
                        ruleId: request.params.ruleId,
                        ...request.body,
                    },
                    deps,
                )
                return { ok: true as const }
            },
        })

        app.route({
            ...deleteMuteRuleContract,
            handler: async (request) => ({
                ok: true as const,
                ...(await deleteMuteRule(
                    {
                        userId: signedInUserId(request),
                        ruleId: request.params.ruleId,
                    },
                    deps,
                )),
            }),
        })

        app.route({
            ...unmutePostContract,
            handler: async (request) => {
                await unmutePost(
                    { userId: signedInUserId(request), ...request.body },
                    deps,
                )
                return { ok: true as const }
            },
        })

        app.route({
            ...hideShortsContract,
            handler: async (request) => ({
                ok: true as const,
                ...(await setHideShorts(
                    { userId: signedInUserId(request), ...request.body },
                    deps,
                )),
            }),
        })
    }
}
