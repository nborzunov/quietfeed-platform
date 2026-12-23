import { DomUtils } from "htmlparser2"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { shortPostText } from "../../domain/posts/shortPost.js"
import { telegramChannelLink } from "../../domain/sources/sourceLink.js"
import { messages as m } from "../i18n/en.js"
import {
    cardHtml,
    escapeHtml,
    imageHtml,
    linkHtml,
    quoteHtml,
    webUrl,
} from "../platforms/postHtml.js"
import {
    allByClass,
    background,
    byClass,
    hasClass,
    plainText,
    richText,
    type Element,
} from "./telegramHtml.js"

/** The number of a message in its channel. */
export function messageNumber(message: Element): number | undefined {
    const number = message.attribs["data-post"]?.match(/\/(\d+)$/)?.[1]
    return number ? Number(number) : undefined
}

/** The main name of the channel a message is shown in. */
export function messageChannel(message: Element): string | undefined {
    return message.attribs["data-post"]?.match(/^(\w+)\//)?.[1]?.toLowerCase()
}

export function messageTime(message: Element): number | undefined {
    const date = byClass(message, "tgme_widget_message_date")
    const [time] = date ? DomUtils.getElementsByTagName("time", date) : []
    const at = Date.parse(time?.attribs.datetime ?? "")
    return Number.isNaN(at) ? undefined : at
}

/**
 * The Post of a message in `channel`; none for a notice, such as a new
 * channel photo, or a message forwarded from elsewhere.
 */
export function telegramPost(
    channel: string,
    message: Element,
): FetchedFeedItem[] {
    const number = messageNumber(message)
    const time = messageTime(message)
    if (
        !number ||
        time === undefined ||
        hasClass(message, "service_message") ||
        isForwarded(channel, message)
    )
        return []
    const link = `https://t.me/${channel}/${number}`

    // What it answers and links to have texts and pictures of their own.
    const answered = take(message, "tgme_widget_message_reply")
    const preview = take(message, "tgme_widget_message_link_preview")
    const written = byClass(message, "js-message_text")
    const media = messageMedia(message, link)
    const card = preview && linkedPage(preview)

    const text = written ? plainText(written).trim() : ""
    const words = shortPostText(
        text ||
            media.name ||
            card?.title ||
            (answered ? m.socialPost.quotePost : m.socialPost.postOnTelegram),
    )
    const content = [
        answered ? quotedMessage(answered) : "",
        media.html,
        written ? richText(written, telegramChannelLink(channel)) : "",
        card ? cardHtml(card) : "",
    ].join("")
    const imageUrl = webUrl(media.imageUrl ?? card?.image)
    return [
        {
            // Not its address, which feeds made by others use as their id.
            id: `telegram:${channel}/${number}`,
            link,
            pubDate: new Date(time).toISOString(),
            content:
                content ||
                `<p>${linkHtml(link, escapeHtml(m.socialPost.openOnTelegram))}</p>`,
            summary: words.contentSnippet,
            ...words,
            ...(imageUrl ? { imageUrl } : {}),
        },
    ]
}

/** Forwarded from somewhere else than the channel itself: a repost. */
function isForwarded(channel: string, message: Element): boolean {
    if (!byClass(message, "tgme_widget_message_forwarded_from")) return false
    const origin = byClass(message, "tgme_widget_message_forwarded_from_name")
    const from = origin?.attribs.href?.toLowerCase()
    return ![channel, messageChannel(message)].some(
        (own) => own && from?.startsWith(`https://t.me/${own}/`),
    )
}

/** Takes a part out of the message, so the rest can be read without it. */
function take(message: Element, name: string): Element | undefined {
    const part = byClass(message, name)
    if (part) DomUtils.removeElement(part)
    return part
}

function quotedMessage(answered: Element): string {
    const author = byClass(answered, "tgme_widget_message_author_name")
    const text = byClass(answered, "js-message_reply_text")
    return quoteHtml({
        url: answered.attribs.href,
        name: author && plainText(author).trim(),
        text: text && plainText(text).trim(),
    })
}

/** A linked page as Telegram previews it. */
function linkedPage(preview: Element) {
    const says = (name: string) => {
        const element = byClass(preview, name)
        return element && plainText(element).trim()
    }
    const image = [
        "link_preview_image",
        "link_preview_right_image",
        "link_preview_video_thumb",
    ]
        .map((name) => background(byClass(preview, name)))
        .find(Boolean)
    return {
        url: preview.attribs.href,
        title: says("link_preview_title") || says("link_preview_site_name"),
        description: says("link_preview_description"),
        image,
    }
}

type Media = {
    html: string
    /** What names a message that has no words. */
    name?: string
    imageUrl?: string
}

/** Everything a message holds besides words. Only pictures show here. */
function messageMedia(message: Element, link: string): Media {
    const parts: Media[] = []
    const leadsTo = (name: string): Media => ({
        name,
        html: `<p>${linkHtml(link, escapeHtml(name))}</p>`,
    })
    const plays = (thumb: Element | undefined): Media => {
        const name = m.socialPost.video
        const imageUrl = webUrl(background(thumb))
        if (!imageUrl) return leadsTo(name)
        const image = imageHtml({ url: imageUrl, alt: name })
        return { name, imageUrl, html: `<p>${linkHtml(link, image)}</p>` }
    }
    for (const element of DomUtils.findAll(() => true, message.children)) {
        const is = (name: string) =>
            hasClass(element, `tgme_widget_message_${name}`)
        if (is("photo_wrap")) {
            const imageUrl = webUrl(background(element))
            if (!imageUrl) continue
            const html = `<p>${imageHtml({ url: imageUrl })}</p>`
            parts.push({ name: m.socialPost.photo, imageUrl, html })
        } else if (is("video_player"))
            parts.push(
                plays(byClass(element, "tgme_widget_message_video_thumb")),
            )
        else if (is("roundvideo_player"))
            parts.push(
                plays(byClass(element, "tgme_widget_message_roundvideo_thumb")),
            )
        else if (is("sticker")) {
            const imageUrl = webUrl(element.attribs["data-webp"])
            const name = m.socialPost.sticker
            if (!imageUrl) parts.push(leadsTo(name))
            else {
                const html = `<p>${imageHtml({ url: imageUrl, alt: name })}</p>`
                parts.push({ name, imageUrl, html })
            }
        } else if (is("voice_player")) parts.push(leadsTo(m.socialPost.audio))
        else if (is("document_wrap")) {
            const title = byClass(element, "tgme_widget_message_document_title")
            parts.push(
                leadsTo(
                    (title && plainText(title).trim()) ||
                        m.socialPost.attachment,
                ),
            )
        } else if (is("poll")) parts.push(poll(element, link))
    }
    return {
        html: parts.map((part) => part.html).join(""),
        name: parts[0]?.name,
        imageUrl: parts.find((part) => part.imageUrl)?.imageUrl,
    }
}

/** A poll's question and options; voting happens on Telegram. */
function poll(element: Element, link: string): Media {
    const says = (part: Element | undefined) =>
        part ? plainText(part).trim() : ""
    const question = says(byClass(element, "tgme_widget_message_poll_question"))
    const options = allByClass(element, "tgme_widget_message_poll_option_text")
        .map(says)
        .filter(Boolean)
        .map((option) => `<li>${escapeHtml(option)}</li>`)
    return {
        name: question,
        html:
            (question ? `<p>${escapeHtml(question)}</p>` : "") +
            (options.length > 0 ? `<ul>${options.join("")}</ul>` : "") +
            `<p>${linkHtml(link, m.socialPost.voteOnTelegram)}</p>`,
    }
}
