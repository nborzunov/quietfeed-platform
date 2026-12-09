import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { AccountMailer } from "../../application/accounts/accountDeps.js"
import type { Mailer } from "../../application/auth/authDeps.js"
import type {
    EmailSender,
    OutgoingEmail,
} from "../../application/delivery/deliveryDeps.js"
import { MAX_SEND_TIMEOUT_MS } from "../../domain/notifications/emailDelivery.js"

export type AppMailer = Mailer & AccountMailer & EmailSender

export interface MailLog {
    info(message: string): void
}

export function consoleMailer(log: MailLog): AppMailer {
    return {
        async sendSignInCode(email, code) {
            log.info(`sign-in code for ${email}: ${code}`)
        },
        async sendAccountDeleted() {
            log.info(
                "account deletion notice (not delivered without a mail provider)",
            )
        },
        async sendEmail(email) {
            log.info(
                `email (not delivered without a mail provider): ${email.subject}\n${email.text}`,
            )
        },
    }
}

export const RESEND_EMAILS_URL = "https://api.resend.com/emails"

/**
 * Resend's answer to an idempotency key reused with a different body: 409 with
 * `name: "invalid_idempotent_request"` (https://resend.com/docs/api-reference/errors).
 * Our bodies change between attempts (signed unsubscribe links carry their issue
 * time), so for a delivery's key this means an earlier attempt was accepted.
 */
async function isAcceptedEarlier(response: Response): Promise<boolean> {
    if (response.status !== 409) return false
    const body = (await response.json().catch(() => null)) as {
        name?: unknown
    } | null
    return body?.name === "invalid_idempotent_request"
}

export function resendMailer(
    apiKey: string,
    from: string,
    timeoutMs = MAX_SEND_TIMEOUT_MS,
    onDirectDeliveryFailed?: (error: unknown) => void,
): AppMailer {
    async function post(
        body: Record<string, unknown>,
        idempotencyKey?: string,
    ) {
        const response = await fetch(RESEND_EMAILS_URL, {
            method: "POST",
            headers: {
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                ...(idempotencyKey
                    ? { "idempotency-key": idempotencyKey }
                    : {}),
            },
            body: JSON.stringify({ from, ...body }),
            // A send is over before the reconciler treats its delivery as stuck.
            signal: AbortSignal.timeout(timeoutMs),
        })
        if (response.ok) return
        if (idempotencyKey && (await isAcceptedEarlier(response))) return
        throw new Error(`Could not send the email (${response.status}).`)
    }
    function send(email: string, subject: string, text: string) {
        return post({ to: [email], subject, text }).catch((error: unknown) => {
            onDirectDeliveryFailed?.(error)
            throw error
        })
    }
    return {
        sendSignInCode(email, code) {
            return send(
                email,
                "Your sign-in code",
                `Your sign-in code is ${code}. It expires in ten minutes.`,
            )
        },
        sendAccountDeleted(email) {
            return send(
                email,
                "Your Media Crawler account was deleted",
                "Your Media Crawler account and the data stored for it have been deleted. If you did not request this, sign in again to create a new account and secure your email.",
            )
        },
        sendEmail(email: OutgoingEmail) {
            return post(
                {
                    to: [email.to],
                    subject: email.subject,
                    html: email.html,
                    text: email.text,
                    headers: email.headers,
                },
                email.idempotencyKey,
            )
        },
    }
}

/**
 * Dev/test mail sink: logs like the console mailer and also writes each email as
 * one JSON file (`to`, `subject`, `html`, `text`, `headers`) into `dir`, where the
 * end-to-end suite reads it. Never used in production.
 */
export function fileMailSink(dir: string, log: MailLog): AppMailer {
    const console = consoleMailer(log)
    let sequence = 0
    const write = (message: Record<string, unknown>) => {
        mkdirSync(dir, { recursive: true })
        sequence += 1
        const name = `${Date.now()}-${process.pid}-${sequence}.json`
        writeFileSync(
            path.join(dir, name),
            JSON.stringify({ ...message, at: new Date().toISOString() }),
        )
    }
    return {
        async sendSignInCode(email, code) {
            await console.sendSignInCode(email, code)
            write({ kind: "sign-in-code", to: email, code })
        },
        async sendAccountDeleted(email) {
            await console.sendAccountDeleted(email)
            write({ kind: "account-deleted", to: email })
        },
        async sendEmail(email) {
            await console.sendEmail(email)
            write({ kind: "email", ...email })
        },
    }
}

export function createMailer(
    config: {
        NODE_ENV?: string
        RESEND_API_KEY?: string
        MAIL_FROM?: string
        MAIL_SINK_DIR?: string
    },
    log: MailLog,
    options: {
        sendTimeoutMs?: number
        onDirectDeliveryFailed?: (error: unknown) => void
    } = {},
): AppMailer {
    if (config.NODE_ENV !== "production") {
        const sink = present(config.MAIL_SINK_DIR)
        return sink ? fileMailSink(sink, log) : consoleMailer(log)
    }

    const apiKey = present(config.RESEND_API_KEY)
    const from = present(config.MAIL_FROM)
    if (apiKey && from)
        return resendMailer(
            apiKey,
            from,
            options.sendTimeoutMs ?? MAX_SEND_TIMEOUT_MS,
            options.onDirectDeliveryFailed,
        )
    if (apiKey || from) {
        throw new Error("RESEND_API_KEY and MAIL_FROM must both be set")
    }
    return consoleMailer(log)
}

function present(value: string | undefined): string | undefined {
    const trimmed = value?.trim()
    if (!trimmed) return undefined
    return trimmed
}
