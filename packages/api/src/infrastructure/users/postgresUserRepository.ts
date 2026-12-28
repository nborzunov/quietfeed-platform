import { and, eq, lt } from "drizzle-orm"
import { User } from "../../domain/users/user.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { users } from "../db/schema.js"

function toUser(row: typeof users.$inferSelect): User {
    return new User({
        id: row.id,
        email: row.email,
        createdAt: new Date(row.createdAt),
    })
}

export class PostgresUserRepository implements UserRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async findById(id: string): Promise<User | null> {
        const rows = await this.database.current
            .select()
            .from(users)
            .where(eq(users.id, id))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toUser(row)
    }

    async findByEmail(email: string): Promise<User | null> {
        const rows = await this.database.current
            .select()
            .from(users)
            .where(eq(users.email, email))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toUser(row)
    }

    async recordActivity(id: string, at: Date): Promise<void> {
        const hourAgo = new Date(at.getTime() - 60 * 60 * 1000)
        await this.database.current
            .update(users)
            .set({ lastActiveAt: at })
            .where(and(eq(users.id, id), lt(users.lastActiveAt, hourAgo)))
    }

    async save(user: User): Promise<void> {
        await this.database.current.insert(users).values({
            id: user.id,
            email: user.email,
            createdAt: user.createdAt,
        })
    }
}
