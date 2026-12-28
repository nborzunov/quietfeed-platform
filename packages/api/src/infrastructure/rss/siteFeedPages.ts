import { Parser } from "htmlparser2"
import type {
    FeedChoice,
    FeedPages,
    FoundFeeds,
} from "../../application/feeds/feedPages.js"
import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { InvalidRawRssLink, NoFeedFound } from "../../domain/sources/source.js"
import { FEED_ACCEPT, readRssFeed } from "./rssFeed.js"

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

/** Reads a site's pages through the guarded Source transport. */
export class SiteFeedPages implements FeedPages {
    constructor(
        private readonly fetchPage: typeof fetch,
        private readonly trustedHosts?: TrustedFeedHosts,
        private readonly budgetMs = BUDGET_MS,
    ) {}

    async feedsAt(link: string): Promise<FoundFeeds> {
        const deadline = AbortSignal.timeout(this.budgetMs)
        const page = await this.#page(link, deadline)
        if (!page) return { rssLink: link }
        const announced = this.#announced(page.html, page.address).filter(
            (choice) => choice.link !== link,
        )
        if (announced.length > 1) return { choices: announced }
        const found =
            announced[0]?.link ??
            (await this.#atCommonPath(page.address, deadline))
        if (!found) throw new NoFeedFound()
        return { rssLink: found }
    }

    /** The web page at `link`; undefined for anything else, refusals included. */
    async #page(
        link: string,
        signal: AbortSignal,
    ): Promise<{ html: string; address: string } | undefined> {
        try {
            const response = await this.fetchPage(link, {
                headers: { accept: `${FEED_ACCEPT}, text/html;q=0.5` },
                signal,
            })
            const html = await response.text()
            if (!isWebPage(html)) return undefined
            return { html, address: response.url || link }
        } catch (error) {
            if (error instanceof InvalidRawRssLink) throw error
            // Loading it as a feed would only wait as long again.
            if (signal.aborted)
                throw new SourceUnavailable("Provider could not be reached")
            return undefined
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

    async #atCommonPath(
        address: string,
        signal: AbortSignal,
    ): Promise<string | undefined> {
        for (const path of COMMON_PATHS) {
            const link = this.#canonical(path, address)
            if (!link || signal.aborted) return undefined
            try {
                await readRssFeed(this.fetchPage, link, signal)
                return link
            } catch {
                // Not here: a missing page, or one that is no feed.
            }
        }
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
