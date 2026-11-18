import type { Session } from "./sessionRepository.js"

const CODE_TTL_MS = 10 * 60 * 1000
const RESEND_AFTER_MS = 60 * 1000
const MAX_ATTEMPTS = 5
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

export type SignInCode = {
    id: string
    email: string
    codeHash: string
    expiresAt: Date
    attempts: number
    createdAt: Date
    usedAt: Date | null
}

export type VerificationDecision = "reject" | "record-failed-attempt" | "consume"

/** Sign-in lifecycle decisions; storage and secret comparison are supplied by callers. */
export class SignInChallenge {
    constructor(readonly state: Readonly<SignInCode>) {}

    static issue(input: { id: string; email: string; codeHash: string }, now: Date): SignInChallenge {
        return new SignInChallenge({
            ...input,
            createdAt: now,
            expiresAt: new Date(now.getTime() + CODE_TTL_MS),
            attempts: 0,
            usedAt: null,
        })
    }

    retryAfterSeconds(now: Date): number {
        const remaining = RESEND_AFTER_MS - (now.getTime() - this.state.createdAt.getTime())
        return remaining > 0 ? Math.max(1, Math.ceil(remaining / 1000)) : 0
    }

    verify(candidate: string, matches: boolean, now: Date): VerificationDecision {
        if (!/^\d{6}$/.test(candidate)
            || this.state.usedAt !== null
            || this.state.attempts >= MAX_ATTEMPTS
            || this.state.expiresAt.getTime() <= now.getTime()) {
            return "reject"
        }
        return matches ? "consume" : "record-failed-attempt"
    }
}

export function issueSession(input: { tokenHash: string; userId: string }, now: Date): Session {
    return {
        ...input,
        expiresAt: new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000),
    }
}
