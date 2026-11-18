import { and, eq, gt } from "drizzle-orm"
import type { Session, SessionRepository } from "../../domain/auth/sessionRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { sessions } from "../db/schema.js"

export class PostgresSessionRepository implements SessionRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async insert(session: Session): Promise<void> {
        await this.database.current.insert(sessions).values({
            tokenHash: session.tokenHash,
            userId: session.userId,
            expiresAt: session.expiresAt,
        })
    }

    async findActiveUserId(tokenHash: string, now: Date): Promise<string | null> {
        const rows = await this.database.current
            .select({ userId: sessions.userId })
            .from(sessions)
            .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
            .limit(1)
        return rows[0]?.userId ?? null
    }

    async delete(tokenHash: string): Promise<void> {
        await this.database.current.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
    }
}
