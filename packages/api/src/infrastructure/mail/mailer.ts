import type { AccountMailer } from "../../application/accounts/accountDeps.js"
import type { Mailer } from "../../application/auth/authDeps.js"
import type {
    EmailSender,
    OutgoingEmail,
} from "../../application/delivery/deliveryDeps.js"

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

export function resendMailer(apiKey: string, from: string): AppMailer {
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
        })
        if (!response.ok) {
            throw new Error(`Could not send the email (${response.status}).`)
        }
    }
    function send(email: string, subject: string, text: string) {
        return post({ to: [email], subject, text })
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

export function createMailer(
    config: { NODE_ENV?: string; RESEND_API_KEY?: string; MAIL_FROM?: string },
    log: MailLog,
): AppMailer {
    if (config.NODE_ENV !== "production") return consoleMailer(log)

    const apiKey = present(config.RESEND_API_KEY)
    const from = present(config.MAIL_FROM)
    if (apiKey && from) return resendMailer(apiKey, from)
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
