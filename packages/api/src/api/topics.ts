import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import {
    createTopic,
    deleteTopic,
    getTopicTree,
    moveSubscription,
    moveTopic,
    renameTopic,
    saveTopicStructure,
    topicRevision,
    type TopicDeps,
} from "../application/topics/topics.js"
import type { TopicTree } from "../domain/topics/topicTree.js"
import {
    createTopicContract,
    deleteTopicContract,
    getTopicsContract,
    moveSubscriptionContract,
    moveTopicContract,
    renameTopicContract,
    saveTopicStructureContract,
    type TopicTreeView,
} from "./contracts/index.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"

export interface TopicRouteOptions {
    deps: TopicDeps
    sessionUserId: SessionUserId
}

function view(tree: TopicTree): { ok: true; tree: TopicTreeView } {
    return {
        ok: true,
        tree: {
            revision: topicRevision(tree),
            topics: tree.topics.map(({ id, parentId, name, position }) => ({
                id,
                parentId,
                name,
                position,
            })),
            subscriptions: tree.subscriptions.map(
                ({ rssLink, topicId, position }) => ({
                    rssLink,
                    topicId,
                    position,
                }),
            ),
        },
    }
}

/** Topics: the signed-in user's folders of Subscriptions (contracts in `contracts/topics.ts`). */
export function topicRoutes(options: TopicRouteOptions): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...getTopicsContract,
            handler: async (request) =>
                view(await getTopicTree(signedInUserId(request), deps)),
        })

        app.route({
            ...createTopicContract,
            handler: async (request) =>
                view(
                    await createTopic(
                        { userId: signedInUserId(request), ...request.body },
                        deps,
                    ),
                ),
        })

        app.route({
            ...renameTopicContract,
            handler: async (request) =>
                view(
                    await renameTopic(
                        {
                            userId: signedInUserId(request),
                            topicId: request.params.topicId,
                            name: request.body.name,
                        },
                        deps,
                    ),
                ),
        })

        app.route({
            ...moveTopicContract,
            handler: async (request) =>
                view(
                    await moveTopic(
                        {
                            userId: signedInUserId(request),
                            topicId: request.params.topicId,
                            to: request.body,
                        },
                        deps,
                    ),
                ),
        })

        app.route({
            ...moveSubscriptionContract,
            handler: async (request) => {
                const { rssLink, ...to } = request.body
                return view(
                    await moveSubscription(
                        { userId: signedInUserId(request), rssLink, to },
                        deps,
                    ),
                )
            },
        })

        app.route({
            ...deleteTopicContract,
            handler: async (request) =>
                view(
                    await deleteTopic(
                        {
                            userId: signedInUserId(request),
                            topicId: request.params.topicId,
                        },
                        deps,
                    ),
                ),
        })

        app.route({
            ...saveTopicStructureContract,
            handler: async (request) =>
                view(
                    await saveTopicStructure(
                        {
                            userId: signedInUserId(request),
                            revision: request.body.revision,
                            structure: request.body,
                        },
                        deps,
                    ),
                ),
        })
    }
}
