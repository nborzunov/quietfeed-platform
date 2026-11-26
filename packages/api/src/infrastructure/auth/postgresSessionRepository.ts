import { and, eq, gt } from "drizzle-orm"
import type {
    Session,
    SessionRepository,
} from "../../domain/auth/sessionRepository.js"
import { User } from "../../domain/users/user.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { sessions, users } from "../db/schema.js"

function activeSession(tokenHash: string, now: Date) {
    return and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now))
}

export class PostgresSessionRepository implements SessionRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async insert(session: Session): Promise<void> {
        await this.database.current.insert(sessions).values({
            tokenHash: session.tokenHash,
            userId: session.userId,
            expiresAt: session.expiresAt,
        })
    }

    async findActiveUserId(
        tokenHash: string,
        now: Date,
    ): Promise<string | null> {
        // The session's foreign key guarantees its user exists.
        const rows = await this.database.current
            .select({ userId: sessions.userId })
            .from(sessions)
            .where(activeSession(tokenHash, now))
            .limit(1)
        return rows[0]?.userId ?? null
    }

    async findActiveUser(tokenHash: string, now: Date): Promise<User | null> {
        const [row] = await this.database.current
            .select({
                id: users.id,
                email: users.email,
                createdAt: users.createdAt,
            })
            .from(sessions)
            .innerJoin(users, eq(sessions.userId, users.id))
            .where(activeSession(tokenHash, now))
            .limit(1)
        return row ? new User(row) : null
    }

    async delete(tokenHash: string): Promise<void> {
        await this.database.current
            .delete(sessions)
            .where(eq(sessions.tokenHash, tokenHash))
    }
}
