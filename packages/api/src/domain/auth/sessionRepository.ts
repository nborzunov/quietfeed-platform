export type Session = {
    tokenHash: string
    userId: string
    expiresAt: Date
}

export interface SessionRepository {
    insert(session: Session): Promise<void>
    findActiveUserId(tokenHash: string, now: Date): Promise<string | null>
    delete(tokenHash: string): Promise<void>
}
