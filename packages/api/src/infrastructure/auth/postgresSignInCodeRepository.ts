import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { SignInCode, SignInCodeRepository } from "../../domain/auth/signInCodeRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { signInCodes } from "../db/schema.js"

function toSignInCode(row: typeof signInCodes.$inferSelect): SignInCode {
    return {
        id: row.id,
        email: row.email,
        codeHash: row.codeHash,
        expiresAt: new Date(row.expiresAt),
        attempts: row.attempts,
        createdAt: new Date(row.createdAt),
        usedAt: row.usedAt ? new Date(row.usedAt) : null,
    }
}

export class PostgresSignInCodeRepository implements SignInCodeRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async latest(email: string): Promise<SignInCode | null> {
        const rows = await this.database.current
            .select()
            .from(signInCodes)
            .where(eq(signInCodes.email, email))
            .orderBy(desc(signInCodes.createdAt))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSignInCode(row)
    }

    async invalidateUnused(email: string, usedAt: Date): Promise<void> {
        await this.database.current
            .update(signInCodes)
            .set({ usedAt })
            .where(and(eq(signInCodes.email, email), isNull(signInCodes.usedAt)))
    }

    async insert(code: SignInCode): Promise<void> {
        await this.database.current.insert(signInCodes).values({
            id: code.id,
            email: code.email,
            codeHash: code.codeHash,
            expiresAt: code.expiresAt,
            attempts: code.attempts,
            createdAt: code.createdAt,
            usedAt: code.usedAt,
        })
    }

    async incrementAttempts(id: string): Promise<void> {
        await this.database.current
            .update(signInCodes)
            .set({ attempts: sql`${signInCodes.attempts} + 1` })
            .where(eq(signInCodes.id, id))
    }

    async markUsed(id: string, usedAt: Date): Promise<boolean> {
        const rows = await this.database.current
            .update(signInCodes)
            .set({ usedAt })
            .where(and(eq(signInCodes.id, id), isNull(signInCodes.usedAt)))
            .returning({ id: signInCodes.id })
        return rows.length > 0
    }

    async delete(id: string): Promise<void> {
        await this.database.current.delete(signInCodes).where(eq(signInCodes.id, id))
    }
}
