export type EmailDeliveryStatus =
    "pending" | "sending" | "sent" | "skipped" | "failed"

export const EMAIL_DELIVERY_STATUSES: readonly EmailDeliveryStatus[] = [
    "pending",
    "sending",
    "sent",
    "skipped",
    "failed",
]

/** One email per notification or per Digest. */
export type EmailDeliveryTarget =
    | { kind: "notification"; notificationId: string }
    | { kind: "digest"; digestId: string }

export class InvalidEmailDelivery extends Error {
    constructor(message: string) {
        super(message)
    }
}

/**
 * How long the provider remembers an idempotency key, with a margin: Resend
 * keeps keys for 24 hours (https://resend.com/docs/dashboard/emails/idempotency-keys).
 */
export const IDEMPOTENCY_WINDOW_MS = 23 * 60 * 60 * 1000

export const IDEMPOTENCY_WINDOW_PASSED =
    "Not re-sent: the provider's idempotency window has passed, so a re-send could deliver it twice"

export function usedUpReason(maxAttempts: number): string {
    return `Used up its ${maxAttempts} attempts`
}

/** What a run, or the reconciler, may do with a delivery now. */
export type DeliveryStep =
    | { kind: "done" }
    /**
     * Another run probably holds the claim (by the caller's clock). Advisory:
     * the store's `claim` decides with its own clock, so a run still tries it.
     */
    | { kind: "held" }
    | { kind: "fail"; reason: string }
    | { kind: "claim" }

/** The longest one provider request may take. */
export const MAX_SEND_TIMEOUT_MS = 30_000

/** What a run may do once it asked the store to claim a delivery. */
export type ClaimResult =
    /** The store refused: another run holds the claim or changed it first. */
    | { kind: "refused" }
    /** Claimed, but sending could deliver it twice: fail the claimed delivery. */
    | { kind: "fail"; delivery: EmailDelivery; reason: string }
    | { kind: "send"; delivery: EmailDelivery }

export type DeliveryPolicy = {
    /** Failed attempts before the delivery is failed (also the job's attempts). */
    readonly maxAttempts: number
    /** How long one provider request may take before it is aborted. */
    readonly sendTimeoutMs: number
    /** How long a claim is held: longer than one attempt can take. */
    readonly claimLeaseMs: number
}

/**
 * Sizes the timing rules together. One provider request ends within half the
 * reconciler's stuck threshold (at most `MAX_SEND_TIMEOUT_MS`), and a claim is
 * held for twice that (rendering plus the send), so an attempt is always over
 * before its claim can be taken over or its delivery counts as stuck.
 */
export function deliveryPolicy(input: {
    maxAttempts: number
    stuckAfterMs: number
}): DeliveryPolicy {
    const sendTimeoutMs = Math.min(
        MAX_SEND_TIMEOUT_MS,
        Math.floor(input.stuckAfterMs / 2),
    )
    return {
        maxAttempts: input.maxAttempts,
        sendTimeoutMs,
        claimLeaseMs: 2 * sendTimeoutMs,
    }
}

/**
 * The durable record that a notification or Digest should be emailed exactly
 * once, given a provider that honours the idempotency key `email-delivery/<id>`.
 *
 * `pending` deliveries are (re)enqueued by the reconciler. `sending` is a claim a
 * run takes before working on it and holds for `claimLeaseMs` (its `updatedAt`
 * is the claim time). A `sending` delivery whose lease ran out (its run died, or
 * saving `sent` failed) is claimed again and re-sent with the same key, whatever
 * its attempt count, until the provider's idempotency window has passed; then
 * it is failed rather than risk a second email. `attempts` counts failed
 * attempts, the delivery's retry budget. `skipped` records that the channels did
 * not allow email at send time; `failed` is the dead-letter state.
 */
export class EmailDelivery {
    readonly id: string
    readonly userId: string
    readonly target: EmailDeliveryTarget
    readonly status: EmailDeliveryStatus
    readonly attempts: number
    readonly lastError?: string
    readonly createdAt: Date
    readonly updatedAt: Date
    readonly sentAt?: Date

    constructor(input: {
        id: string
        userId: string
        target: EmailDeliveryTarget
        status?: EmailDeliveryStatus
        attempts?: number
        lastError?: string
        createdAt: Date
        updatedAt?: Date
        sentAt?: Date
    }) {
        const id = input.id.trim()
        const userId = input.userId.trim()
        if (id.length === 0)
            throw new InvalidEmailDelivery("Delivery id is required")
        if (userId.length === 0)
            throw new InvalidEmailDelivery("User id is required")
        const status = input.status ?? "pending"
        if (!EMAIL_DELIVERY_STATUSES.includes(status))
            throw new InvalidEmailDelivery("Delivery status is invalid")
        const attempts = input.attempts ?? 0
        if (!Number.isInteger(attempts) || attempts < 0)
            throw new InvalidEmailDelivery("Attempts must be a whole number")

        this.id = id
        this.userId = userId
        this.target = input.target
        this.status = status
        this.attempts = attempts
        this.lastError = input.lastError
        this.createdAt = input.createdAt
        this.updatedAt = input.updatedAt ?? input.createdAt
        this.sentAt = input.sentAt
    }

    /** Sent, skipped or failed: nothing more will happen. */
    get done(): boolean {
        return this.status !== "pending" && this.status !== "sending"
    }

    /**
     * Whether the provider may already have seen its idempotency key: it was
     * claimed for a send, or an attempt failed (a timed-out send may still have
     * been accepted).
     */
    get keyMayBeUsed(): boolean {
        return this.status === "sending" || this.attempts > 0
    }

    /**
     * A `sending` delivery is never dead-lettered: its email may already be
     * accepted, and only the idempotent re-send (or the key window) ends it.
     * A failed job for it is replaced instead.
     */
    get survivesDeadLetter(): boolean {
        return this.status === "sending"
    }

    /**
     * Whether re-sending could deliver it twice: its key may have been used and
     * the provider's idempotency window has passed. Measured from `createdAt`,
     * never later than the first send, so it errs towards failing. Act on it
     * only after the store's `claim` succeeded: a run holding a live claim may
     * be sending right now.
     */
    pastIdempotencyWindow(now: Date): boolean {
        return (
            this.keyMayBeUsed &&
            now.getTime() - this.createdAt.getTime() >= IDEMPOTENCY_WINDOW_MS
        )
    }

    /**
     * Decides after the store's `claim` of this (pre-claim) delivery returned
     * `claimed`. The idempotency window is acted on only here, holding the
     * claim, so a run sending under a live lease is never failed by another.
     */
    afterClaim(claimed: EmailDelivery | null, now: Date): ClaimResult {
        if (!claimed) return { kind: "refused" }
        if (this.pastIdempotencyWindow(now))
            return {
                kind: "fail",
                delivery: claimed,
                reason: IDEMPOTENCY_WINDOW_PASSED,
            }
        return { kind: "send", delivery: claimed }
    }

    /**
     * The next step for a run or the reconciler. A `sending` delivery outside its
     * lease is claimed again regardless of its attempts: its email may already
     * be accepted, and the idempotency key makes the re-send safe (see
     * `pastIdempotencyWindow` for when it is failed instead).
     */
    next(now: Date, policy: DeliveryPolicy): DeliveryStep {
        if (this.done) return { kind: "done" }
        if (this.status === "pending" && this.attempts >= policy.maxAttempts)
            return { kind: "fail", reason: usedUpReason(policy.maxAttempts) }
        if (
            this.status === "sending" &&
            now.getTime() - this.updatedAt.getTime() < policy.claimLeaseMs
        )
            return { kind: "held" }
        return { kind: "claim" }
    }

    /**
     * The claim: held until `at` plus the lease. Does not count an attempt.
     * Stores stamp `at` with their own clock (`EmailDeliveryRepository.claim`).
     */
    markSending(at: Date): EmailDelivery {
        if (this.done)
            throw new InvalidEmailDelivery("A finished delivery is not sent")
        return new EmailDelivery({ ...this, status: "sending", updatedAt: at })
    }

    /**
     * An attempt failed before `sent` was recorded. Counts it; the delivery is
     * failed on the last attempt of the row or of its job, otherwise pending.
     */
    attemptFailed(
        at: Date,
        error: string,
        policy: Pick<DeliveryPolicy, "maxAttempts">,
        options: { lastJobAttempt: boolean },
    ): EmailDelivery {
        const attempts = this.attempts + 1
        const last = options.lastJobAttempt || attempts >= policy.maxAttempts
        return new EmailDelivery({
            ...this,
            status: last ? "failed" : "pending",
            attempts,
            updatedAt: at,
            lastError: error,
        })
    }

    markSent(at: Date): EmailDelivery {
        return new EmailDelivery({
            ...this,
            status: "sent",
            updatedAt: at,
            sentAt: at,
            lastError: undefined,
        })
    }

    /** Channels did not allow email at send time; saved choices are untouched. */
    markSkipped(at: Date): EmailDelivery {
        return new EmailDelivery({ ...this, status: "skipped", updatedAt: at })
    }

    markFailed(at: Date, error: string): EmailDelivery {
        return new EmailDelivery({
            ...this,
            status: "failed",
            updatedAt: at,
            lastError: error,
        })
    }
}
