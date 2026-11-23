export type EmailDeliveryStatus = "pending" | "sent" | "skipped" | "failed"

export const EMAIL_DELIVERY_STATUSES: readonly EmailDeliveryStatus[] = [
    "pending",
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
 * The durable record that a notification or Digest should be emailed once.
 * `pending` deliveries are (re)enqueued by the reconciler; `skipped` records that
 * the channels did not allow email at send time; `failed` is the dead-letter state.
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

    /** Deterministic queue job id, so a duplicate enqueue is dropped by the queue. */
    get jobId(): string {
        return `email-delivery:${this.id}`
    }

    get done(): boolean {
        return this.status !== "pending"
    }

    recordAttempt(at: Date): EmailDelivery {
        return new EmailDelivery({
            ...this,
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

    markRetrying(at: Date, error: string): EmailDelivery {
        return new EmailDelivery({ ...this, updatedAt: at, lastError: error })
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
