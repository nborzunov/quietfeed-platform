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

/** Why a delivery left mid-send is never retried. */
export const SEND_OUTCOME_UNKNOWN =
    "Send outcome unknown: an earlier attempt may have sent this email"

/**
 * The durable record that a notification or Digest should be emailed at most once.
 * `pending` deliveries are (re)enqueued by the reconciler. `sending` is the claim
 * taken right before handing the email to the provider: a delivery found still
 * `sending` may have been sent, so it is failed rather than sent again. `skipped`
 * records that the channels did not allow email at send time; `failed` is the
 * dead-letter state.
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

    /** An earlier attempt claimed it and never recorded the result. */
    get sendOutcomeUnknown(): boolean {
        return this.status === "sending"
    }

    /** The claim taken right before sending; counts the attempt. */
    markSending(at: Date): EmailDelivery {
        if (this.status !== "pending")
            throw new InvalidEmailDelivery(
                "Only a pending delivery can be sent",
            )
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
