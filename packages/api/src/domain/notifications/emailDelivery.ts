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
 * The durable record that a notification or Digest should be emailed exactly once.
 * `pending` deliveries are (re)enqueued by the reconciler. `sending` is the claim a
 * run takes before working on it: only one run holds it, and a delivery found
 * still `sending` (its run died, or saving `sent` failed) is claimed again and
 * re-sent with the same provider idempotency key. `skipped` records that the
 * channels did not allow email at send time; `failed` is the dead-letter state.
 * `attempts` counts claims and is the delivery's own retry budget.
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

    /** Whether it has had `maxAttempts` claims and must not be tried again. */
    usedUp(maxAttempts: number): boolean {
        return this.attempts >= maxAttempts
    }

    /**
     * Claims it for one attempt and counts the attempt. A delivery still
     * `sending` from a run that never recorded its result is claimed again.
     */
    markSending(at: Date): EmailDelivery {
        if (this.done)
            throw new InvalidEmailDelivery("A finished delivery is not sent")
        return new EmailDelivery({
            ...this,
            status: "sending",
            attempts: this.attempts + 1,
            updatedAt: at,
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

    /** The provider refused the email, so it was not sent; try again later. */
    markRetrying(at: Date, error: string): EmailDelivery {
        return new EmailDelivery({
            ...this,
            status: "pending",
            updatedAt: at,
            lastError: error,
        })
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
