export type SignInCode = {
    id: string
    email: string
    codeHash: string
    expiresAt: Date
    attempts: number
    createdAt: Date
    usedAt: Date | null
}

export interface SignInCodeRepository {
    latest(email: string): Promise<SignInCode | null>
    invalidateUnused(email: string, usedAt: Date): Promise<void>
    insert(code: SignInCode): Promise<void>
    incrementAttempts(id: string): Promise<void>
    markUsed(id: string, usedAt: Date): Promise<boolean>
    delete(id: string): Promise<void>
}
