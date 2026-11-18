import type { Mailer } from "../../application/auth/authDeps.js"

export interface MailLog {
    info(message: string): void
}

export function consoleMailer(log: MailLog): Mailer {
    return {
        async sendSignInCode(email, code) {
            log.info(`sign-in code for ${email}: ${code}`)
        },
    }
}

export function resendMailer(apiKey: string, from: string): Mailer {
    return {
        async sendSignInCode(email, code) {
            const response = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    authorization: `Bearer ${apiKey}`,
                    "content-type": "application/json",
                },
                body: JSON.stringify({
                    from,
                    to: [email],
                    subject: "Your sign-in code",
                    text: `Your sign-in code is ${code}. It expires in ten minutes.`,
                }),
            })
            if (!response.ok) {
                throw new Error(`Could not send the sign-in email (${response.status}).`)
            }
        },
    }
}

export function createMailer(
    config: { NODE_ENV?: string; RESEND_API_KEY?: string; MAIL_FROM?: string },
    log: MailLog,
): Mailer {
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
