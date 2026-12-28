import { visibleText } from "../posts/visibleText.js"
import { normalized, type MuteText } from "./muteRule.js"

/** A Post for matching; its HTML is read only when a rule asks for the text. */
export function muteText(post: {
    title: string
    content?: string
    isShort?: boolean | null
}): MuteText {
    let text: string | undefined
    return {
        title: normalized(post.title),
        get text() {
            return (text ??= normalized(visibleText(post.content ?? "")))
        },
        isShort: post.isShort ?? null,
    }
}
