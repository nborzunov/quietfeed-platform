import { z } from "zod"
import { failure } from "./common.js"

/*
 * Topics: the signed-in user's nested folders of Subscriptions. Every change
 * answers with the whole structure, so the client never merges partial state.
 * 404 `topic-not-found` for a Topic the user doesn't have, 400 `invalid-topic`
 * for an empty or long name or a Topic moved inside itself, 400
 * `not-subscribed` for a Source the user doesn't follow.
 */

const topicId = z.string().min(1).max(100)
const parentId = topicId.nullable()
const topicNameInput = z.string().max(500)

export const topicView = z.object({
    id: z.string(),
    parentId: z.string().nullable(),
    name: z.string(),
    /** Order among the Topics of the same parent ("Organized list"). */
    position: z.number().int().nonnegative(),
})

export const subscriptionPlaceView = z.object({
    rssLink: z.string(),
    /** Null at the root. */
    topicId: z.string().nullable(),
    /** Order among the Subscriptions of the same Topic. */
    position: z.number().int().nonnegative(),
})

const revision = z.string().regex(/^[a-f0-9]{64}$/)
export const topicTreeView = z.object({
    revision,
    topics: z.array(topicView),
    subscriptions: z.array(subscriptionPlaceView),
})

export type TopicView = z.infer<typeof topicView>
export type SubscriptionPlaceView = z.infer<typeof subscriptionPlaceView>
export type TopicTreeView = z.infer<typeof topicTreeView>

const treeResponse = z.object({ ok: z.literal(true), tree: topicTreeView })
const changeResponses = {
    200: treeResponse,
    400: failure,
    401: failure,
    404: failure,
} as const
const topicParams = z.object({ topicId })
/** Where a move puts an item: a Topic (null for the root) and its index there. */
const destination = {
    parentId,
    index: z.number().int().nonnegative().max(100_000).optional(),
}

export const getTopicsContract = {
    method: "GET",
    url: "/topics",
    schema: { response: { 200: treeResponse, 401: failure } },
} as const

/** A new Topic at the end of its level. */
export const createTopicContract = {
    method: "POST",
    url: "/topics",
    schema: {
        body: z.object({
            name: topicNameInput,
            parentId,
            rssLink: z.string().min(1).optional(),
        }),
        response: changeResponses,
    },
} as const

export const renameTopicContract = {
    method: "PATCH",
    url: "/topics/:topicId",
    schema: {
        params: topicParams,
        body: z.object({ name: topicNameInput }),
        response: changeResponses,
    },
} as const

/** Moves a Topic with everything under it. */
export const moveTopicContract = {
    method: "POST",
    url: "/topics/:topicId/move",
    schema: {
        params: topicParams,
        body: z.object(destination),
        response: changeResponses,
    },
} as const

/** Moves a Subscription into a Topic, or to the root. */
export const moveSubscriptionContract = {
    method: "POST",
    url: "/topics/subscriptions/move",
    schema: {
        body: z.object({ rssLink: z.string().min(1), ...destination }),
        response: changeResponses,
    },
} as const

/**
 * Deletes a Topic; what it holds moves up one level and stays subscribed. The
 * client confirms first.
 */
export const deleteTopicContract = {
    method: "DELETE",
    url: "/topics/:topicId",
    schema: { params: topicParams, response: changeResponses },
} as const

/**
 * Saves the structure dialog's draft: every Topic it shows, in order (an id
 * the server doesn't know is a new Topic), the Subscriptions in order, and the
 * Topics it deletes. Only those are deleted; a Topic the draft never saw stays.
 */
export const saveTopicStructureContract = {
    method: "PUT",
    url: "/topics",
    schema: {
        body: z.object({
            revision,
            topics: z
                .array(
                    z.object({ id: topicId, parentId, name: topicNameInput }),
                )
                .max(2000),
            subscriptions: z
                .array(
                    z.object({ rssLink: z.string().min(1), topicId: parentId }),
                )
                .max(10_000),
            deletedTopicIds: z.array(topicId).max(2000),
        }),
        response: { ...changeResponses, 409: failure },
    },
} as const
