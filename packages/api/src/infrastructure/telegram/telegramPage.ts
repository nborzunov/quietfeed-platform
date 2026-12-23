import { DomUtils, parseDocument } from "htmlparser2"
import { UnreadableAnswer } from "../platforms/readAnswer.js"
import { webUrl } from "../platforms/postHtml.js"
import { allByClass, byClass, type Element } from "./telegramHtml.js"
import { messageChannel, messageTime } from "./telegramPost.js"

/** One page of a channel's public preview, its messages oldest first. */
export type TelegramPreview = {
    kind: "preview"
    /** The channel's main name; it may have been asked for by another. */
    name?: string
    title?: string
    imageUrl?: string
    messages: Element[]
    /** The id older messages come before; undefined on the first page. */
    before?: string
}

/**
 * Where Telegram leads when a name has no preview: a channel that turned it
 * off, something that is not a channel, or a name nobody uses in public.
 */
export type TelegramProfile =
    { kind: "channel" } | { kind: "other" } | { kind: "missing" }

export function telegramPage(html: string): TelegramPreview | TelegramProfile {
    const document = parseDocument(html)
    const text = (name: string) => {
        const element = byClass(document, name)
        return element && DomUtils.textContent(element).trim()
    }
    const info = byClass(document, "tgme_channel_info")
    if (info) {
        const [picture] = DomUtils.getElementsByTagName("img", info)
        const messages = allByClass(document, "tgme_widget_message")
        // A changed page must not look like a channel without messages.
        const readable =
            messages.length > 0
                ? messages.some((message) => messageTime(message))
                : byClass(document, "tme_no_messages_found")
        if (!readable) throw new UnreadableAnswer()
        return {
            kind: "preview",
            // The header repeats the name that was asked for.
            name:
                messages.map(messageChannel).find(Boolean) ??
                text("tgme_channel_info_header_username")?.replace(/^@/, ""),
            title: text("tgme_channel_info_header_title"),
            imageUrl: webUrl(picture?.attribs.src),
            messages,
            before: allByClass(document, "tme_messages_more")
                .map((link) => link.attribs["data-before"])
                .find(Boolean),
        }
    }
    if (!byClass(document, "tgme_page")) throw new UnreadableAnswer()
    if (!byClass(document, "tgme_page_title")) return { kind: "missing" }
    const counts = allByClass(document, "tgme_page_extra")
    return {
        kind: counts.some((count) =>
            /\bsubscribers?\b/.test(DomUtils.textContent(count)),
        )
            ? "channel"
            : "other",
    }
}
