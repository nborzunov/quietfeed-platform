import { Parser } from "htmlparser2"
import type { Validator } from "../../application/feeds/feedFetcher.js"
import {
    FeedSearchRefused,
    type FeedChoice,
} from "../../application/feeds/feedPages.js"
import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { InvalidRawRssLink, NoFeedFound } from "../../domain/sources/source.js"
import { readIfChanged } from "../http/onlyIfChanged.js"
import { complete } from "../platforms/readSource.js"
import { FEED_ACCEPT, parseRssFeed } from "./rssFeed.js"

/** What an address answered, to be read again without asking it again. */
export type SiteAnswer = {
    /** Gives the answer to any request, or throws the refusal. */
    fetchPage: typeof fetch
    validators: Validator[]
}

/** `answer` is what `rssLink` said, when it was asked. */
export type SiteFeeds =
    { rssLink: string; answer?: SiteAnswer } | { choices: FeedChoice[] }

/** The time one preview has; the page and every address tried share it. */
const BUDGET_MS = 15_000

/** Where sites that announce no feed most often keep one, likeliest first. */
const COMMON_PATHS = [
    "/feed",
    "/rss.xml",
    "/feed.xml",
    "/atom.xml",
    "/index.xml",
    "/rss",
]

const FEED_TYPES = new Set(["application/rss+xml", "application/atom+xml"])

/** A page rather than a feed: its first element decides. */
function isWebPage(text: string): boolean {
    const start = text.slice(0, 5000)
    const page = start.search(/<!doctype html|<html[\s>]/i)
    const feed = start.search(/<(?:rss|feed|rdf:rdf)[\s>]/i)
    return page >= 0 && (feed < 0 || page < feed)
}

async function isFeed(response: Response, link: string): Promise<boolean> {
    try {
        await parseRssFeed(await response.text(), link)
        return response.ok
    } catch {
        return false
    }
}

/** Reads a site's pages through the guarded Source transport. */
export class SiteFeedPages {
    constructor(
        private readonly fetchPage: typeof fetch,
        private readonly trustedHosts?: TrustedFeedHosts,
        private readonly budgetMs = BUDGET_MS,
    ) {}

    /**
     * `link` itself when it is a feed, or when only loading it can say what is
     * wrong with it; else the feeds of the page it opens. Throws `NoFeedFound`.
     */
    async feedsAt(link: string): Promise<SiteFeeds> {
        const deadline = AbortSignal.timeout(this.budgetMs)
        const { answer, response, error } = await this.#ask(
            link,
            `${FEED_ACCEPT}, text/html;q=0.5`,
            deadline,
        )
        if (error instanceof InvalidRawRssLink) throw error
        // Loading it as a feed would only wait as long again.
        if (!response && deadline.aborted)
            throw new SourceUnavailable("Provider could not be reached")
        const html = response ? await response.text() : ""
        if (!isWebPage(html)) return { rssLink: link, answer }
        const address = response?.url || link
        const announced = this.#announced(html, address).filter(
            (choice) => choice.link !== link,
        )
        if (announced.length > 1) return { choices: announced }
        if (announced[0]) return { rssLink: announced[0].link }
        const found = await this.#atCommonPath(address, deadline)
        if (!found) throw new NoFeedFound()
        return found
    }

    /** Asks an address once; without a response it refused, as `answer` tells. */
    async #ask(
        link: string,
        accept: string,
        signal: AbortSignal,
    ): Promise<{ answer: SiteAnswer; response?: Response; error?: unknown }> {
        try {
            const { value, validators } = await readIfChanged([], async () =>
                complete(
                    await this.fetchPage(link, { headers: { accept }, signal }),
                ),
            )
            const response = value!
            const copy = () =>
                Object.defineProperty(response.clone(), "url", {
                    value: response.url,
                })
            return {
                answer: { fetchPage: async () => copy(), validators },
                response: copy(),
            }
        } catch (error) {
            const refuse = async () => {
                throw error
            }
            return { answer: { fetchPage: refuse, validators: [] }, error }
        }
    }

    #announced(html: string, address: string): FeedChoice[] {
        let base = address
        const links: { href: string; title: string }[] = []
        const parser = new Parser({
            onopentag(name, { rel, type, href, title }) {
                if (!href) return
                if (name === "base" && base === address)
                    base = URL.canParse(href, address)
                        ? new URL(href, address).href
                        : address
                if (
                    name === "link" &&
                    rel?.toLowerCase().split(/\s+/).includes("alternate") &&
                    FEED_TYPES.has(type?.split(";")[0]!.trim().toLowerCase())
                )
                    links.push({ href, title: title?.trim() ?? "" })
            },
        })
        parser.end(html)
        const choices = new Map<string, FeedChoice>()
        for (const { href, title } of links) {
            const link = this.#canonical(href, base)
            if (link && !choices.has(link)) choices.set(link, { title, link })
        }
        return [...choices.values()]
    }

    /**
     * The first common address with a feed. One that is down is passed over, but
     * then the site may have a feed after all, so its refusal is what is thrown.
     */
    async #atCommonPath(
        address: string,
        signal: AbortSignal,
    ): Promise<{ rssLink: string; answer: SiteAnswer } | undefined> {
        let down: FeedSearchRefused | undefined
        for (const path of COMMON_PATHS) {
            const link = this.#canonical(path, address)
            if (!link) continue
            const { answer, response, error } = await this.#ask(
                link,
                FEED_ACCEPT,
                signal,
            )
            // Too slow to tell: the site may well have a feed.
            if (signal.aborted)
                throw new SourceUnavailable("Provider could not be reached")
            if (error instanceof SourceUnavailable) {
                // It asked us to wait: no more requests now.
                if (error.status === 429)
                    throw new FeedSearchRefused(link, error)
                if (!error.status || error.status >= 500)
                    down ??= new FeedSearchRefused(link, error)
            }
            if (response && (await isFeed(response, link)))
                return { rssLink: link, answer }
        }
        if (down) throw down
        return undefined
    }

    /** As a pasted feed link is stored; undefined for one that never could be. */
    #canonical(href: string, base: string): string | undefined {
        if (!URL.canParse(href, base)) return undefined
        try {
            return canonicalizeRssLink(
                new URL(href, base).href,
                this.trustedHosts,
            )
        } catch {
            return undefined
        }
    }
}
