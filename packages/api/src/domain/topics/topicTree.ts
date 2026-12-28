/**
 * Topics: a user's own nested folders of Subscriptions. One `TopicTree` holds
 * every Topic of one user and the place of each active Subscription, and owns
 * the rules: Topics nest to any depth without cycles, a Subscription sits in at
 * most one Topic (or at the root), and deleting a Topic moves what it holds up
 * one level, never unsubscribing. Topics and Subscriptions keep separate orders
 * in each level ("Organized list"); Topics always come first. A first
 * Subscription starts at the end of the root level (`NEW_SUBSCRIPTION_PLACE`);
 * a resubscription returns to the place it kept.
 *
 * The file has no runtime imports: the browser fixtures (`tests/ui/fixtures.ts`)
 * load it with Node's type stripping, which can't resolve `.js` specifiers.
 */

export const MAX_TOPIC_NAME_LENGTH = 200

/**
 * Where a first Subscription goes: the root, after every Subscription there.
 * The Subscription repository applies it when it stores the Subscription.
 */
export const NEW_SUBSCRIPTION_PLACE = { topicId: null, at: "end" } as const

export type TopicNode = {
    id: string
    /** Null at the root. */
    parentId: string | null
    name: string
    /** Order among the Topics of the same parent, from 0. */
    position: number
}

export type SubscriptionPlace = {
    rssLink: string
    /** Null at the root. */
    topicId: string | null
    /** Order among the Subscriptions of the same Topic, from 0. */
    position: number
}

/** Where a move puts an item: a parent (null for the root) and an optional index there. */
export type TopicDestination = { parentId: string | null; index?: number }

/** A whole structure from the structure dialog, in the order to keep. */
export type TopicStructure = {
    /** Every Topic the draft shows, in order. An id the tree doesn't know is a new Topic. */
    topics: { id: string; parentId: string | null; name: string }[]
    subscriptions: { rssLink: string; topicId: string | null }[]
    /** The Topics the reader deleted (and confirmed). Only these are deleted. */
    deletedTopicIds: string[]
}

/** A level of the tree: its Topics with their own levels, then its Subscriptions. */
export type TopicLevel = {
    topics: { topic: TopicNode; level: TopicLevel }[]
    subscriptions: string[]
}

export class TopicNotFound extends Error {
    readonly topicId: string
    constructor(topicId: string) {
        super("This Topic doesn't exist")
        this.topicId = topicId
    }
}

/** The Subscription has no place in the tree: the user doesn't follow it (API `not-subscribed`). */
export class SubscriptionNotPlaced extends Error {
    readonly rssLink: string
    constructor(rssLink: string) {
        super("You are not subscribed to this feed")
        this.rssLink = rssLink
    }
}

export class InvalidTopic extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class StaleTopicStructure extends Error {
    constructor() {
        super("Topics changed after this draft was opened")
    }
}

/** A Topic name: trimmed, 1 to 200 characters. */
export function topicName(value: string): string {
    const name = value.trim()
    if (name.length === 0) throw new InvalidTopic("A Topic needs a name")
    if ([...name].length > MAX_TOPIC_NAME_LENGTH)
        throw new InvalidTopic("A Topic name has at most 200 characters")
    return name
}

function byPosition<T extends { position: number }>(left: T, right: T) {
    return left.position - right.position
}

/** Numbers each sibling group 0…n−1, keeping the order of `position`, then input order. */
function renumber<T extends { position: number }>(
    items: readonly T[],
    groupOf: (item: T) => string | null,
): T[] {
    const groups = new Map<string | null, T[]>()
    for (const item of items) {
        const group = groupOf(item)
        const members = groups.get(group)
        if (members) members.push(item)
        else groups.set(group, [item])
    }
    const positions = new Map<T, number>()
    for (const members of groups.values())
        members
            .toSorted(byPosition)
            .forEach((item, index) => positions.set(item, index))
    return items.map((item) => ({ ...item, position: positions.get(item)! }))
}

/** Puts `item` at `index` among `siblings` (the end when absent) and numbers them again. */
function insertAt<T extends { position: number }>(
    siblings: readonly T[],
    item: T,
    index: number | undefined,
): T[] {
    const ordered = siblings.toSorted(byPosition)
    const at =
        index === undefined
            ? ordered.length
            : Math.max(0, Math.min(Math.trunc(index), ordered.length))
    ordered.splice(at, 0, item)
    return ordered.map((member, position) => ({ ...member, position }))
}

export class TopicTree {
    readonly userId: string
    readonly topics: readonly TopicNode[]
    readonly subscriptions: readonly SubscriptionPlace[]
    private readonly topicsById: ReadonlyMap<string, TopicNode>

    constructor(input: {
        userId: string
        topics: readonly TopicNode[]
        subscriptions: readonly SubscriptionPlace[]
    }) {
        const ids = new Set<string>()
        for (const topic of input.topics) {
            if (ids.has(topic.id))
                throw new InvalidTopic("Two Topics share an id")
            ids.add(topic.id)
        }
        const topics = input.topics.map((topic) => {
            if (topic.parentId !== null && !ids.has(topic.parentId))
                throw new TopicNotFound(topic.parentId)
            return { ...topic, name: topicName(topic.name) }
        })
        const links = new Set<string>()
        for (const place of input.subscriptions) {
            if (links.has(place.rssLink))
                throw new InvalidTopic("A Subscription is in one place only")
            links.add(place.rssLink)
            if (place.topicId !== null && !ids.has(place.topicId))
                throw new TopicNotFound(place.topicId)
        }
        this.userId = input.userId
        this.topics = renumber(topics, (topic) => topic.parentId)
        this.subscriptions = renumber(
            input.subscriptions,
            (place) => place.topicId,
        )
        this.topicsById = new Map(this.topics.map((topic) => [topic.id, topic]))
        const checked = new Set<string>()
        for (const topic of this.topics) {
            const path = new Set<string>()
            let id: string | null = topic.id
            while (id !== null && !checked.has(id)) {
                if (path.has(id))
                    throw new InvalidTopic("A Topic can't be inside itself")
                path.add(id)
                id = this.topic(id).parentId
            }
            for (const ancestor of path) checked.add(ancestor)
        }
    }

    topic(id: string): TopicNode {
        const topic = this.topicsById.get(id)
        if (!topic) throw new TopicNotFound(id)
        return topic
    }

    /** The parent chain from `topicId` up to the root, nearest first. */
    ancestorIds(topicId: string | null): string[] {
        const chain: string[] = []
        let current = topicId
        while (current !== null) {
            chain.push(current)
            current = this.topicsById.get(current)?.parentId ?? null
        }
        return chain
    }

    /** The Topic and every Topic below it. */
    subtreeIds(topicId: string): string[] {
        this.topic(topicId)
        const found = [topicId]
        for (let index = 0; index < found.length; index++)
            for (const topic of this.topics)
                if (topic.parentId === found[index]) found.push(topic.id)
        return found
    }

    /** The Sources of every Subscription anywhere under the Topic: its Post list. */
    subscriptionsUnder(topicId: string): string[] {
        const inside = new Set(this.subtreeIds(topicId))
        return this.subscriptions
            .filter((place) => place.topicId && inside.has(place.topicId))
            .map((place) => place.rssLink)
    }

    /** One level and everything below it, in the organized order (Topics first). */
    outline(parentId: string | null = null): TopicLevel {
        return {
            topics: this.topics
                .filter((topic) => topic.parentId === parentId)
                .toSorted(byPosition)
                .map((topic) => ({ topic, level: this.outline(topic.id) })),
            subscriptions: this.subscriptions
                .filter((place) => place.topicId === parentId)
                .toSorted(byPosition)
                .map((place) => place.rssLink),
        }
    }

    private with(
        topics: readonly TopicNode[],
        subscriptions: readonly SubscriptionPlace[] = this.subscriptions,
    ): TopicTree {
        return new TopicTree({ userId: this.userId, topics, subscriptions })
    }

    private checkParent(parentId: string | null) {
        if (parentId !== null) this.topic(parentId)
    }

    /** A new Topic, at the end of its level unless `index` says otherwise. */
    createTopic(input: {
        id: string
        name: string
        parentId?: string | null
        index?: number
    }): TopicTree {
        const parentId = input.parentId ?? null
        this.checkParent(parentId)
        if (this.topics.some((topic) => topic.id === input.id))
            throw new InvalidTopic("Two Topics share an id")
        const created: TopicNode = {
            id: input.id,
            parentId,
            name: topicName(input.name),
            position: 0,
        }
        const siblings = this.topics.filter(
            (topic) => topic.parentId === parentId,
        )
        const placed = insertAt(siblings, created, input.index)
        return this.with([
            ...this.topics.filter((topic) => topic.parentId !== parentId),
            ...placed,
        ])
    }

    /**
     * A Topic for each group of an imported file, whose parents come first: the
     * one with that name at that level, in any case, or a new one at its end.
     */
    withGroups(
        groups: readonly { name: string; parent: number | null }[],
        newId: () => string,
    ): { tree: TopicTree; topicIds: string[] } {
        const key = (parentId: string | null, name: string) =>
            JSON.stringify([parentId, name.toLowerCase()])
        const known = new Map<string, string>()
        for (const topic of this.topics.toSorted(byPosition)) {
            const place = key(topic.parentId, topic.name)
            if (!known.has(place)) known.set(place, topic.id)
        }
        const created: TopicNode[] = []
        const topicIds: string[] = []
        for (const group of groups) {
            const parentId =
                group.parent === null ? null : topicIds[group.parent]!
            const name = topicName(group.name)
            const place = key(parentId, name)
            let id = known.get(place)
            if (!id) {
                id = newId()
                known.set(place, id)
                created.push({
                    id,
                    parentId,
                    name,
                    position: this.topics.length + created.length,
                })
            }
            topicIds.push(id)
        }
        return { tree: this.with([...this.topics, ...created]), topicIds }
    }

    renameTopic(id: string, name: string): TopicTree {
        this.topic(id)
        const renamed = topicName(name)
        return this.with(
            this.topics.map((topic) =>
                topic.id === id ? { ...topic, name: renamed } : topic,
            ),
        )
    }

    /** Moves a Topic with everything under it; never into itself or below itself. */
    moveTopic(id: string, to: TopicDestination): TopicTree {
        const moving = this.topic(id)
        this.checkParent(to.parentId)
        if (this.ancestorIds(to.parentId).includes(id))
            throw new InvalidTopic("A Topic can't move inside itself")
        const others = this.topics.filter((topic) => topic.id !== id)
        const siblings = others.filter(
            (topic) => topic.parentId === to.parentId,
        )
        const placed = insertAt(
            siblings,
            { ...moving, parentId: to.parentId },
            to.index,
        )
        return this.with([
            ...others.filter((topic) => topic.parentId !== to.parentId),
            ...placed,
        ])
    }

    /** Moves a Subscription into a Topic, or to the root with `parentId: null`. */
    moveSubscription(rssLink: string, to: TopicDestination): TopicTree {
        const moving = this.subscriptions.find(
            (place) => place.rssLink === rssLink,
        )
        if (!moving) throw new SubscriptionNotPlaced(rssLink)
        this.checkParent(to.parentId)
        const others = this.subscriptions.filter(
            (place) => place.rssLink !== rssLink,
        )
        const siblings = others.filter((place) => place.topicId === to.parentId)
        const placed = insertAt(
            siblings,
            { ...moving, topicId: to.parentId },
            to.index,
        )
        return this.with(this.topics, [
            ...others.filter((place) => place.topicId !== to.parentId),
            ...placed,
        ])
    }

    /**
     * Deletes a Topic. Its Topics and Subscriptions move up one level and take
     * its place, in their order; no Subscription ends.
     */
    deleteTopic(id: string): TopicTree {
        const deleted = this.topic(id)
        const parentId = deleted.parentId
        const level = <T extends { position: number }>(
            items: readonly T[],
            groupOf: (item: T) => string | null,
            assign: (item: T) => T,
            at: number,
        ) => {
            const stay = items
                .filter((item) => groupOf(item) === parentId)
                .toSorted(byPosition)
            const lifted = items
                .filter((item) => groupOf(item) === id)
                .toSorted(byPosition)
                .map(assign)
            stay.splice(at, 0, ...lifted)
            return [
                ...items.filter(
                    (item) =>
                        groupOf(item) !== parentId && groupOf(item) !== id,
                ),
                ...stay.map((item, position) => ({ ...item, position })),
            ]
        }
        const topics = level(
            this.topics.filter((topic) => topic.id !== id),
            (topic) => topic.parentId,
            (topic) => ({ ...topic, parentId }),
            deleted.position,
        )
        // Subscriptions follow the parent's own Subscriptions (Topics come first).
        const subscriptions = level(
            this.subscriptions,
            (place) => place.topicId,
            (place) => ({ ...place, topicId: parentId }),
            this.subscriptions.filter((place) => place.topicId === parentId)
                .length,
        )
        return this.with(topics, subscriptions)
    }

    /** Topics in this tree that `next` no longer has. */
    deletedIn(next: TopicTree): TopicNode[] {
        const kept = new Set(next.topics.map((topic) => topic.id))
        return this.topics.filter((topic) => !kept.has(topic.id))
    }

    /**
     * Replaces the structure with one edited as a whole (the structure dialog).
     * Topics the tree doesn't know are created with ids from `newId`. Only the
     * Topics it names in `deletedTopicIds` are deleted: a Topic or Subscription
     * the draft never saw (added in another tab meanwhile) stays where it was,
     * or moves up to the nearest Topic that stays. A Subscription the user no
     * longer follows is ignored.
     */
    restructure(structure: TopicStructure, newId: () => string): TopicTree {
        const ids = new Map<string, string>()
        for (const topic of structure.topics) {
            if (ids.has(topic.id))
                throw new InvalidTopic("Two Topics share an id")
            const known = this.topics.some(
                (existing) => existing.id === topic.id,
            )
            ids.set(topic.id, known ? topic.id : newId())
        }
        const resolve = (id: string | null) => {
            if (id === null) return null
            const resolved = ids.get(id)
            if (!resolved) throw new TopicNotFound(id)
            return resolved
        }
        const deleted = new Set(structure.deletedTopicIds)
        if (structure.topics.some((topic) => deleted.has(topic.id)))
            throw new InvalidTopic("A deleted Topic can't stay")
        const listed = structure.topics.map((topic, position) => ({
            id: ids.get(topic.id)!,
            parentId: resolve(topic.parentId),
            name: topic.name,
            position,
        }))
        const unseen = this.topics.filter(
            (topic) => !ids.has(topic.id) && !deleted.has(topic.id),
        )
        const kept = new Set([
            ...listed.map((topic) => topic.id),
            ...unseen.map((topic) => topic.id),
        ])
        const nearestKept = (topicId: string | null) =>
            this.ancestorIds(topicId).find((id) => kept.has(id)) ?? null
        const topics = [
            ...listed,
            ...unseen.map((topic) => ({
                ...topic,
                parentId: nearestKept(topic.parentId),
                position: listed.length + topic.position,
            })),
        ]
        const followed = new Set(this.subscriptions.map((p) => p.rssLink))
        const placedLinks = new Set<string>()
        const placed: SubscriptionPlace[] = []
        structure.subscriptions.forEach((place, position) => {
            if (!followed.has(place.rssLink)) return
            placedLinks.add(place.rssLink)
            placed.push({
                rssLink: place.rssLink,
                topicId: resolve(place.topicId),
                position,
            })
        })
        const offset = structure.subscriptions.length
        for (const place of this.subscriptions)
            if (!placedLinks.has(place.rssLink))
                placed.push({
                    ...place,
                    topicId: nearestKept(place.topicId),
                    position: offset + place.position,
                })
        return this.with(topics, placed)
    }
}
