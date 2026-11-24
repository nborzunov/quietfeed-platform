import type { User } from "../users/user.js"

export type Session = {
    tokenHash: string
    userId: string
    expiresAt: Date
}

export interface SessionRepository {
    insert(session: Session): Promise<void>
    findActiveUserId(tokenHash: string, now: Date): Promise<string | null>
    findActiveUser(tokenHash: string, now: Date): Promise<User | null>
    delete(tokenHash: string): Promise<void>
}
