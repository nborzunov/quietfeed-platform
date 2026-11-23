import type { EmailLinkBuilder } from "../../application/delivery/deliverEmail.js"
import type { UnsubscribeTarget } from "../../domain/notifications/unsubscribeToken.js"

/** Web pages linked from emails. */
export const MANAGE_NOTIFICATIONS_PATH = "/settings?tab=notifications"
export const UNSUBSCRIBE_PAGE_PATH = "/unsubscribe"
export const ONE_CLICK_UNSUBSCRIBE_PATH = "/unsubscribe/one-click"

/**
 * Absolute links for emails. Pages live on the web origin; the one-click
 * unsubscribe target is an API route (the web origin proxies API paths, so both
 * origins are the same unless `API_PUBLIC_URL` says otherwise).
 */
export function emailLinkBuilder(options: {
    webOrigin: string
    apiOrigin?: string
    sign: (target: UnsubscribeTarget, issuedAt: Date) => string
    now: () => Date
}): EmailLinkBuilder {
    const web = trimSlash(options.webOrigin)
    const api = trimSlash(options.apiOrigin ?? options.webOrigin)
    const url = (origin: string, path: string) =>
        `${origin}${path.startsWith("/") ? path : `/${path}`}`
    return {
        appUrl: (path) => url(web, path),
        manageNotificationsUrl: url(web, MANAGE_NOTIFICATIONS_PATH),
        unsubscribe(target) {
            const query = new URLSearchParams({
                token: options.sign(target, options.now()),
            })
            return {
                pageUrl: `${url(web, UNSUBSCRIBE_PAGE_PATH)}?${query}`,
                oneClickUrl: `${url(api, ONE_CLICK_UNSUBSCRIBE_PATH)}?${query}`,
            }
        },
    }
}

function trimSlash(origin: string): string {
    return origin.trim().replace(/\/+$/, "")
}
