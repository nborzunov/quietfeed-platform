import { randomUUID } from "node:crypto"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type {
    TopicDestination,
    TopicStructure,
    TopicTree,
} from "../../domain/topics/topicTree.js"
import type { Transaction } from "../transaction.js"

export interface TopicDeps {
    topics: TopicRepository
    transaction: Transaction
    /** Ids for new Topics; random UUIDs unless a test fixes them. */
    newTopicId?: () => string
}

export function getTopicTree(userId: string, deps: Pick<TopicDeps, "topics">) {
    return deps.topics.load(userId)
}

/** Loads the tree, applies one domain change and stores it, in one transaction. */
function change(
    userId: string,
    deps: TopicDeps,
    apply: (tree: TopicTree, newId: () => string) => TopicTree,
): Promise<TopicTree> {
    const newId = deps.newTopicId ?? randomUUID
    return deps.transaction(async () => {
        const tree = await deps.topics.load(userId)
        const next = apply(tree, newId)
        await deps.topics.save(tree, next)
        return next
    })
}

export function createTopic(
    input: { userId: string; name: string; parentId: string | null },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree, newId) =>
        tree.createTopic({
            id: newId(),
            name: input.name,
            parentId: input.parentId,
        }),
    )
}

export function renameTopic(
    input: { userId: string; topicId: string; name: string },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree) =>
        tree.renameTopic(input.topicId, input.name),
    )
}

export function moveTopic(
    input: { userId: string; topicId: string; to: TopicDestination },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree) =>
        tree.moveTopic(input.topicId, input.to),
    )
}

export function moveSubscription(
    input: { userId: string; rssLink: string; to: TopicDestination },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree) =>
        tree.moveSubscription(input.rssLink, input.to),
    )
}

/** Deletes a Topic; what it holds moves up one level and stays subscribed. */
export function deleteTopic(
    input: { userId: string; topicId: string },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree) => tree.deleteTopic(input.topicId))
}

/** Saves the structure dialog's draft as a whole. */
export function saveTopicStructure(
    input: { userId: string; structure: TopicStructure },
    deps: TopicDeps,
) {
    return change(input.userId, deps, (tree, newId) =>
        tree.restructure(input.structure, newId),
    )
}
