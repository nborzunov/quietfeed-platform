import { and, count, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm"
import {
    MuteRule,
    type MuteField,
    type MuteScope,
} from "../../domain/muting/muteRule.js"
import type {
    ListedMuteRule,
    MuteRuleRepository,
} from "../../domain/muting/muteRuleRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { muteRules, sources, topics, userPosts } from "../db/schema.js"

type Row = typeof muteRules.$inferSelect

function toScope(row: Row): MuteScope {
    if (row.scope === "topic") return { kind: "topic", topicId: row.topicId }
    // The scope check gives a Subscription's rule its Source.
    if (row.scope === "subscription")
        return { kind: "subscription", rssLink: row.rssLink! }
    return { kind: "all" }
}

function toRule(row: Row): MuteRule {
    return new MuteRule({
        id: row.id,
        userId: row.userId,
        phrase: row.phrase,
        field: row.field as MuteField,
        scope: toScope(row),
        expiresAt: row.expiresAt ?? undefined,
        createdAt: row.createdAt,
    })
}

function changeable(rule: MuteRule) {
    const { scope } = rule
    return {
        phrase: rule.phrase,
        field: rule.field,
        scope: scope.kind,
        topicId: scope.kind === "topic" ? scope.topicId : null,
        rssLink: scope.kind === "subscription" ? scope.rssLink : null,
        expiresAt: rule.expiresAt ?? null,
    }
}

const owned = (userId: string, ruleId: string) =>
    and(eq(muteRules.userId, userId), eq(muteRules.id, ruleId))

export class PostgresMuteRuleRepository implements MuteRuleRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async listByUser(userId: string): Promise<ListedMuteRule[]> {
        const rows = await this.database.current
            .select({
                rule: muteRules,
                topicName: topics.name,
                sourceTitle: sources.title,
                mutedCount: sql<number>`(select cast(count(*) as int) from ${userPosts} where ${userPosts.muteRuleId} = ${muteRules.id})`,
            })
            .from(muteRules)
            .leftJoin(topics, eq(topics.id, muteRules.topicId))
            .leftJoin(sources, eq(sources.rssLink, muteRules.rssLink))
            .where(eq(muteRules.userId, userId))
            .orderBy(desc(muteRules.createdAt), desc(muteRules.id))
        return rows.map(({ rule, topicName, sourceTitle, mutedCount }) => {
            const scopeName = topicName ?? sourceTitle
            return {
                rule: toRule(rule),
                mutedCount,
                ...(scopeName ? { scopeName } : {}),
            }
        })
    }

    async find(
        userId: string,
        ruleId: string,
        { forUpdate = false } = {},
    ): Promise<MuteRule | null> {
        const query = this.database.current
            .select()
            .from(muteRules)
            .where(owned(userId, ruleId))
        const [row] = await (forUpdate ? query.for("update") : query)
        return row ? toRule(row) : null
    }

    async listActive(userIds: string[], now: Date): Promise<MuteRule[]> {
        const rules: MuteRule[] = []
        for (const ids of batches(userIds)) {
            const rows = await this.database.current
                .select()
                .from(muteRules)
                .where(
                    and(
                        inArray(muteRules.userId, ids),
                        or(
                            isNull(muteRules.expiresAt),
                            gt(muteRules.expiresAt, now),
                        ),
                    ),
                )
                .orderBy(muteRules.createdAt, muteRules.id)
                // What storing a row that names the rule takes anyway, before
                // the rule can go.
                .for("key share")
            rules.push(...rows.map(toRule))
        }
        return rules
    }

    async count(userId: string): Promise<number> {
        const [row] = await this.database.current
            .select({ count: count() })
            .from(muteRules)
            .where(eq(muteRules.userId, userId))
        return row!.count
    }

    async create(rule: MuteRule): Promise<void> {
        await this.database.current.insert(muteRules).values({
            id: rule.id,
            userId: rule.userId,
            createdAt: rule.createdAt,
            ...changeable(rule),
        })
    }

    async save(rule: MuteRule): Promise<void> {
        await this.database.current
            .update(muteRules)
            .set(changeable(rule))
            .where(owned(rule.userId, rule.id))
    }

    async delete(userId: string, ruleId: string): Promise<void> {
        await this.database.current
            .delete(muteRules)
            .where(owned(userId, ruleId))
    }
}
