import type { SignInCode } from "./signIn.js"

export type { SignInCode } from "./signIn.js"

export interface SignInCodeRepository {
    latest(email: string): Promise<SignInCode | null>
    invalidateUnused(email: string, usedAt: Date): Promise<void>
    insert(code: SignInCode): Promise<void>
    incrementAttempts(id: string): Promise<void>
    markUsed(id: string, usedAt: Date): Promise<boolean>
    delete(id: string): Promise<void>
}
