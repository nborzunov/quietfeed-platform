import { z } from "zod"
import { MUTE_DURATIONS, MUTE_FIELDS } from "../../domain/muting/muteRule.js"
import { failure, isoDateTime } from "./common.js"

/*
 * Mute rules and Hide Shorts, for the signed-in user. 404 `mute-rule-not-found`
 * for a rule they don't have, 400 `invalid-mute-rule` for an empty or long
 * phrase, 400 `not-subscribed` and 404 `topic-not-found` for a scope they don't
 * have. Undo of what a new rule or Hide Shorts muted is Undo of Mark all as
 * read, with the `batchId` they answer (`POST /feed/posts/unread`).
 */

const ruleId = z.string().min(1).max(100)
const rssLink = z.string().min(1)

export const muteScope = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("all") }),
    /** Every Subscription under the Topic; null once the Topic is deleted. */
    z.object({
        kind: z.literal("topic"),
        topicId: z.string().min(1).max(100).nullable(),
    }),
    z.object({ kind: z.literal("subscription"), rssLink }),
])

export const muteRuleView = z.object({
    id: z.string(),
    phrase: z.string(),
    field: z.enum(MUTE_FIELDS),
    scope: muteScope,
    /** The Topic's name or the Source's title. */
    scopeName: z.string().optional(),
    /** Absent for a rule that lasts forever. */
    expiresAt: isoDateTime.optional(),
    expired: z.boolean(),
    /** Posts it mutes now. */
    mutedCount: z.number().int().nonnegative(),
})

const ruleInput = {
    // Longer than a phrase may be, so the answer names the reason.
    phrase: z.string().max(1_000),
    field: z.enum(MUTE_FIELDS),
    scope: muteScope,
}

/** Unread Posts muted at once; `batchId` undoes it. */
const mutedBatch = {
    batchId: z.string(),
    count: z.number().int().nonnegative(),
}

export type MuteRuleView = z.infer<typeof muteRuleView>
export type MuteScopeView = z.infer<typeof muteScope>

const failures = { 400: failure, 401: failure, 404: failure } as const
const params = z.object({ ruleId })

/** Newest first. */
export const listMuteRulesContract = {
    method: "GET",
    url: "/mute-rules",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                rules: z.array(muteRuleView),
            }),
            401: failure,
        },
    },
} as const

/** Creates a rule and mutes the unread Posts it matches. */
export const createMuteRuleContract = {
    method: "POST",
    url: "/mute-rules",
    schema: {
        body: z.object({ ...ruleInput, duration: z.enum(MUTE_DURATIONS) }),
        response: {
            200: z.object({ ok: z.literal(true), ruleId, ...mutedBatch }),
            ...failures,
            409: failure,
        },
    },
} as const

/** Changes a rule for future Posts; without `duration` its end stays. */
export const editMuteRuleContract = {
    method: "PUT",
    url: "/mute-rules/:ruleId",
    schema: {
        params,
        body: z.object({
            ...ruleInput,
            duration: z.enum(MUTE_DURATIONS).optional(),
        }),
        response: { 200: z.object({ ok: z.literal(true) }), ...failures },
    },
} as const

/** Deletes a rule; what it muted is read, not muted. The client confirms first. */
export const deleteMuteRuleContract = {
    method: "DELETE",
    url: "/mute-rules/:ruleId",
    schema: {
        params,
        response: {
            200: z.object({
                ok: z.literal(true),
                unmuted: z.number().int().nonnegative(),
            }),
            ...failures,
        },
    },
} as const

/** Brings one Post back as a normal read Post. */
export const unmutePostContract = {
    method: "POST",
    url: "/mute-rules/unmute",
    schema: {
        body: z.object({ postId: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true) }), ...failures },
    },
} as const

/**
 * Hide Shorts for a Subscription with YouTube videos (400
 * `shorts-not-supported` for any other). On, it mutes the unread Shorts and
 * answers their batch; off, its Shorts are read, not muted.
 */
export const hideShortsContract = {
    method: "POST",
    url: "/mute-rules/hide-shorts",
    schema: {
        body: z.object({ rssLink, hide: z.boolean() }),
        response: {
            200: z.object({
                ok: z.literal(true),
                muted: z.object(mutedBatch).optional(),
            }),
            ...failures,
        },
    },
} as const
