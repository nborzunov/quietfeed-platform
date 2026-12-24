import type {
    Notification,
    NotificationTarget,
} from "../../domain/notifications/notification.js"
import type { UnsubscribePurpose } from "../../domain/notifications/unsubscribeToken.js"

/**
 * Email kinds and the template seam. Every email shares one layout (see
 * `infrastructure/mail/templates/layout.ts`), which adds the unsubscribe and
 * "Manage notifications" footer; a template only renders its own body.
 */
export type EmailKind = "new_post" | "new_posts_burst" | "digest"

/** What a template renders, per kind. */
export type EmailSubjects = {
    new_post: {
        notification: Notification
        target: Extract<NotificationTarget, { type: "new_post" }>
    }
    new_posts_burst: {
        notification: Notification
        target: Extract<NotificationTarget, { type: "new_posts_burst" }>
    }
    digest: { digestId: string }
}

export interface EmailRecipient {
    userId: string
    email: string
    /** IANA zone for formatting dates (UTC until the user saves one). */
    timezone: string
}

export interface EmailLinks {
    /** Absolute web URL for an app path, for example `appUrl("/digests/1")`. */
    appUrl(path: string): string
    /** Settings → Notifications. */
    manageNotificationsUrl: string
    /** The confirmation page for this email's unsubscribe action. */
    unsubscribeUrl: string
    /** RFC 8058 one-click endpoint, used by the `List-Unsubscribe` header. */
    oneClickUnsubscribeUrl: string
}

export interface EmailRenderInput<K extends EmailKind = EmailKind> {
    kind: K
    subject: EmailSubjects[K]
    recipient: EmailRecipient
    links: EmailLinks
    now: Date
}

/** A template's own content; the layout wraps it in the shared frame and footer. */
export interface EmailBody {
    /** Email subject line. */
    subject: string
    /** Inbox preview text. */
    preheader?: string
    /** Inner HTML (already escaped; build it with the `markup` helper). */
    html: string
    /** Plain-text body. */
    text: string
}

export interface EmailTemplate<K extends EmailKind = EmailKind> {
    /** Returns null when there is nothing to send any more (for example the Post is gone). */
    render(input: EmailRenderInput<K>): Promise<EmailBody | null>
}

/** Templates by kind. A kind without a template is not sent (its delivery fails visibly). */
export type EmailTemplates = { [K in EmailKind]?: EmailTemplate<K> }

export interface EmailFooter {
    manageNotificationsUrl: string
    privacyUrl: string
    termsUrl: string
    unsubscribe: { purpose: UnsubscribePurpose; url: string }
}

/** Wraps a body in the shared layout. */
export type EmailLayout = (
    body: EmailBody,
    footer: EmailFooter,
) => { html: string; text: string }

export interface OutgoingEmail {
    to: string
    subject: string
    html: string
    text: string
    headers: Record<string, string>
    /** Lets the provider drop a resend after a crash between sending and recording it. */
    idempotencyKey: string
}

export interface EmailSender {
    sendEmail(email: OutgoingEmail): Promise<void>
}

/**
 * `queued`: the job is (or already was) waiting, delayed or running. Without
 * `replaceFinished` nobody looks, so a finished or dead-lettered job, which
 * keeps its id and drops the add, reads as `queued` too; the reconciler
 * settles those.
 * `dead-lettered` (only with `replaceFinished`): the delivery's job used up its
 * attempts; it is not re-added.
 */
export type EnqueueOutcome = "queued" | "dead-lettered"

/** Puts an email delivery on the job queue; duplicate adds collapse into one job. */
export interface EmailDeliveryQueue {
    /**
     * `replaceFinished` re-adds a job whose earlier run completed (the reconciler
     * uses it for deliveries still pending in PostgreSQL, the source of truth).
     * A dead-lettered job is replaced only with `replaceFailed`: for a `sending`
     * delivery, whose job BullMQ may have failed for stalling.
     */
    enqueue(
        deliveryId: string,
        options?: { replaceFinished?: boolean; replaceFailed?: boolean },
    ): Promise<EnqueueOutcome>
}

export interface DeliveryLog {
    info(details: object, message: string): void
    warn(details: object, message: string): void
}
