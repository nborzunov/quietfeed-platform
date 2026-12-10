import type {
    EmailBody,
    EmailFooter,
    EmailLayout,
} from "../../../application/delivery/deliveryDeps.js"
import type { UnsubscribePurpose } from "../../../domain/notifications/unsubscribeToken.js"
import { markup, safeHref, SafeHtml } from "./html.js"

/**
 * Email colors: hex equivalents of the DESIGN.md light roles, because email
 * clients do not support oklch or CSS variables.
 */
export const EMAIL_COLORS = {
    canvas: "#f3efe9",
    reader: "#fdfbf8",
    ink: "#1f2129",
    muted: "#52545e",
    line: "#d9d3ca",
    accent: "#a6402c",
} as const

export const EMAIL_FONT =
    "'Source Sans 3', 'Source Sans Pro', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export const UNSUBSCRIBE_LABELS: Record<UnsubscribePurpose, string> = {
    source_email: "Stop emails from this Source",
    digest_email: "Stop digest emails",
}

export const MANAGE_NOTIFICATIONS_LABEL = "Manage notifications"
export const PRODUCT_NAME = "Media Crawler"

/** A primary action, styled like the app's primary button. */
export function emailButton(label: string, url: string): SafeHtml {
    const href = safeHref(url) ?? "#"
    return markup`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0"><tr><td style="border-radius:999px;background:${EMAIL_COLORS.ink}"><a href="${href}" style="display:inline-block;padding:10px 20px;border-radius:999px;color:${EMAIL_COLORS.canvas};font-family:${EMAIL_FONT};font-size:16px;font-weight:700;text-decoration:none">${label}</a></td></tr></table>`
}

/** An underlined accent text link, like prose links in the app. */
export function emailLink(label: string, url: string): SafeHtml {
    const href = safeHref(url)
    if (!href) return markup`${label}`
    return markup`<a href="${href}" style="color:${EMAIL_COLORS.accent};text-decoration:underline">${label}</a>`
}

/**
 * The shared frame for every notification email: product name, the template's
 * body, then the footer with the email's single unsubscribe action and
 * "Manage notifications", followed by the legal links. Returns the HTML and plain-text versions.
 */
export const renderEmailLayout: EmailLayout = (
    body: EmailBody,
    footer: EmailFooter,
) => {
    const unsubscribeLabel = UNSUBSCRIBE_LABELS[footer.unsubscribe.purpose]
    const preheader = body.preheader
        ? markup`<div style="display:none;max-height:0;overflow:hidden;opacity:0">${body.preheader}</div>`
        : ""
    const font = `font-family:${EMAIL_FONT}`
    const head = markup`<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${body.subject}</title></head>`
    const brand = markup`<tr><td style="padding:0 4px 16px;${font};font-size:16px;font-weight:600;color:${EMAIL_COLORS.muted}">${PRODUCT_NAME}</td></tr>`
    const card = markup`<tr><td style="padding:28px 24px;background:${EMAIL_COLORS.reader};border:1px solid ${EMAIL_COLORS.line};border-radius:16px;${font};font-size:16px;line-height:1.65;color:${EMAIL_COLORS.ink}">${new SafeHtml(body.html)}</td></tr>`
    const links = markup`<tr><td style="padding:20px 4px 0;${font};font-size:14px;line-height:1.5;color:${EMAIL_COLORS.muted}">${emailLink(unsubscribeLabel, footer.unsubscribe.url)} &middot; ${emailLink(MANAGE_NOTIFICATIONS_LABEL, footer.manageNotificationsUrl)}</td></tr>`
    const legal = markup`<tr><td style="padding:8px 4px 0;${font};font-size:14px;line-height:1.5;color:${EMAIL_COLORS.muted}">${emailLink("Privacy policy", footer.privacyUrl)} &middot; ${emailLink("Terms of service", footer.termsUrl)}</td></tr>`
    const frame = markup`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${EMAIL_COLORS.canvas}"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">${brand}${card}${links}${legal}</table></td></tr></table>`
    const document = markup`<!doctype html><html lang="en">${head}<body style="margin:0;padding:0;background:${EMAIL_COLORS.canvas}">${preheader}${frame}</body></html>`
    const text = [
        body.text.trim(),
        "",
        "--",
        `${unsubscribeLabel}: ${footer.unsubscribe.url}`,
        `${MANAGE_NOTIFICATIONS_LABEL}: ${footer.manageNotificationsUrl}`,
        `Privacy policy: ${footer.privacyUrl}`,
        `Terms of service: ${footer.termsUrl}`,
        "",
    ].join("\n")
    return { html: document.value, text }
}
