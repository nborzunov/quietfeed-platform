/*
 * Finds the article in a page's HTML, in a thread of its own: some pages take
 * a parser many seconds, and `articlePages.ts` stops the thread then. The DOM
 * is linkedom's, which has no scripts, styles or network: nothing on the page
 * runs or loads. Imports packages only, so Node can start it from source too.
 */
import { parentPort, workerData } from "node:worker_threads"
import { Readability } from "@mozilla/readability"
import { parseHTML } from "linkedom"

const { html, address } = workerData as { html: string; address: string }
const { document } = parseHTML(html)
const base = document.querySelector("base[href]")?.getAttribute("href") ?? ""
const baseURI = URL.canParse(base, address)
    ? new URL(base, address).href
    : address
// Readability makes the links and pictures it keeps absolute by these.
Object.defineProperties(document, {
    baseURI: { value: baseURI },
    documentURI: { value: address },
})
const article = new Readability(document as unknown as Document).parse()
parentPort!.postMessage(
    article?.content
        ? { title: article.title ?? "", content: article.content }
        : undefined,
)
