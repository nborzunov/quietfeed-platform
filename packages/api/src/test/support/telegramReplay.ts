/** Test support: replays recorded Telegram pages by address. */
import { readFileSync } from "node:fs"
import { createSourceFetch } from "../../infrastructure/rss/sourceTransport.js"

export const CHANNEL_LINK = "https://t.me/s/telegram"

export function recordedPage(name: string): string {
    return readFileSync(
        new URL(
            `../../infrastructure/telegram/responses/${name}.html.txt`,
            import.meta.url,
        ),
        "utf8",
    )
}

export type Page =
    | string
    | {
          status: number
          body?: string
          headers?: Record<string, string>
      }

/**
 * The guarded Source transport over recorded pages, by address with query.
 * Like Telegram, sends a name without a preview to its profile, and shows
 * any other name as one nobody uses. Records every address asked for.
 */
export function telegramSources(
    extra: Record<string, Page> = {},
    /** Answers any address the routes do not. */
    otherwise: (address: string) => Page | undefined = () => undefined,
) {
    const calls: string[] = []
    const routes: Record<string, Page> = {
        [CHANNEL_LINK]: recordedPage("channel-1"),
        [`${CHANNEL_LINK}?before=441`]: recordedPage("channel-2"),
        [`${CHANNEL_LINK}?before=420`]: recordedPage("channel-3"),
        [`${CHANNEL_LINK}?before=1`]: recordedPage("channel-empty"),
        "https://t.me/botfather": recordedPage("profile-bot"),
        ...extra,
    }
    const fetchSource = createSourceFetch({
        resolveHost: async () => ["8.8.8.8"],
        fetchPage: async (input) => {
            const address = String(input instanceof Request ? input.url : input)
            calls.push(address)
            const page = routes[address] ?? otherwise(address)
            if (page === undefined)
                return address.includes("/s/")
                    ? new Response(null, {
                          status: 302,
                          headers: { location: address.replace("/s/", "/") },
                      })
                    : new Response(recordedPage("profile-missing"))
            return typeof page === "string"
                ? new Response(page)
                : new Response(page.body, page)
        },
    })
    return Object.assign(fetchSource, { calls })
}

/** A preview page of Telegram's channel holding `messages`. */
export function previewPage(messages: string, before?: number): string {
    const more = before
        ? `<a class="tme_messages_more" data-before="${before}"></a>`
        : ""
    if (!messages && !before) return recordedPage("channel-empty")
    return recordedPage("channel-empty").replace(
        /<section[^]*<\/section>/,
        () => `<section>${more}${messages}</section>`,
    )
}

/** One message of Telegram's channel around `inner`, its body. */
export function message(
    inner: string,
    {
        number = 500,
        at = "2026-12-01T10:00:00+00:00",
    }: { number?: number; at?: string } = {},
): string {
    return `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="telegram/${number}">
        <div class="tgme_widget_message_bubble">${inner}
        <a class="tgme_widget_message_date" href="https://t.me/telegram/${number}"><time datetime="${at}">10:00</time></a>
        </div></div></div>`
}

export const said = (html: string) =>
    `<div class="tgme_widget_message_text js-message_text" dir="auto">${html}</div>`
