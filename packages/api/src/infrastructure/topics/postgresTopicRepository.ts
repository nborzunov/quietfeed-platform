import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import {
    TopicTree,
    type SubscriptionPlace,
    type TopicNode,
} from "../../domain/topics/topicTree.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { subscriptions, topics, users } from "../db/schema.js"

/** Parents before children, so every inserted parent exists first. */
function parentsFirst(nodes: readonly TopicNode[]): TopicNode[] {
    const ordered: TopicNode[] = []
    const placed = new Set<string>()
    let pending = [...nodes]
    while (pending.length > 0) {
        const ready = pending.filter(
            (node) => node.parentId === null || placed.has(node.parentId),
        )
        if (ready.length === 0) return [...ordered, ...pending]
        for (const node of ready) {
            ordered.push(node)
            placed.add(node.id)
        }
        pending = pending.filter((node) => !placed.has(node.id))
    }
    return ordered
}

function samePlace(left: SubscriptionPlace, right?: SubscriptionPlace) {
    return (
        right !== undefined &&
        left.topicId === right.topicId &&
        left.position === right.position
    )
}

export class PostgresTopicRepository implements TopicRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async load(userId: string): Promise<TopicTree> {
        const db = this.database.current
        // Serializes structure changes per user inside a transaction.
        await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, userId))
            .for("update")
        const [topicRows, placeRows] = await Promise.all([
            db
                .select({
                    id: topics.id,
                    parentId: topics.parentId,
                    name: topics.name,
                    position: topics.position,
                })
                .from(topics)
                .where(eq(topics.userId, userId))
                .orderBy(topics.position, topics.createdAt, topics.id),
            db
                .select({
                    rssLink: subscriptions.rssLink,
                    topicId: subscriptions.topicId,
                    position: subscriptions.position,
                })
                .from(subscriptions)
                .where(
                    and(
                        eq(subscriptions.userId, userId),
                        isNull(subscriptions.removedAt),
                    ),
                )
                .orderBy(
                    subscriptions.position,
                    subscriptions.subscribedAt,
                    subscriptions.rssLink,
                ),
        ])
        return new TopicTree({
            userId,
            topics: topicRows,
            subscriptions: placeRows,
        })
    }

    async save(previous: TopicTree, next: TopicTree): Promise<void> {
        const db = this.database.current
        const userId = next.userId
        const before = new Map(previous.topics.map((t) => [t.id, t]))
        const changedTopics = parentsFirst(next.topics).filter((topic) => {
            const old = before.get(topic.id)
            return (
                !old ||
                old.parentId !== topic.parentId ||
                old.name !== topic.name ||
                old.position !== topic.position
            )
        })
        if (changedTopics.length > 0)
            await db
                .insert(topics)
                .values(changedTopics.map((topic) => ({ ...topic, userId })))
                .onConflictDoUpdate({
                    target: topics.id,
                    set: {
                        parentId: sql`excluded.parent_id`,
                        name: sql`excluded.name`,
                        position: sql`excluded.position`,
                    },
                    setWhere: eq(topics.userId, userId),
                })

        const placesBefore = new Map(
            previous.subscriptions.map((place) => [place.rssLink, place]),
        )
        const moved = next.subscriptions.filter(
            (place) => !samePlace(place, placesBefore.get(place.rssLink)),
        )
        if (moved.length > 0) {
            const rows = sql.join(
                moved.map(
                    (place) =>
                        sql`(${place.rssLink}, ${place.topicId}::text, ${place.position}::int)`,
                ),
                sql`, `,
            )
            await db.execute(sql`
                update ${subscriptions}
                set topic_id = moved.topic_id, position = moved.position
                from (values ${rows}) as moved(rss_link, topic_id, position)
                where ${subscriptions.userId} = ${userId}
                  and ${subscriptions.rssLink} = moved.rss_link
                  and ${subscriptions.removedAt} is null`)
        }

        const deleted = previous.deletedIn(next).map((topic) => topic.id)
        if (deleted.length === 0) return
        // Ended Subscriptions keep their Topic; one whose Topic goes returns to the root.
        await db
            .update(subscriptions)
            .set({ topicId: null })
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    isNotNull(subscriptions.removedAt),
                    inArray(subscriptions.topicId, deleted),
                ),
            )
        await db
            .delete(topics)
            .where(and(eq(topics.userId, userId), inArray(topics.id, deleted)))
    }
}
