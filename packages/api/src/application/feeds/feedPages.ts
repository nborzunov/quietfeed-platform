import type { FetchedFeed } from "./feedFetcher.js"

/** One of the feeds a web page announces. */
export interface FeedChoice {
    /** The site's own name for it, such as "Comments"; empty when it gives none. */
    title: string
    link: string
}

/** What a link leads to: one feed, or several for the reader to pick from. */
export type FoundFeeds =
    | {
          rssLink: string
          /**
           * What the link already answered, refusals included: loading the
           * Source with it asks the site nothing more.
           */
          feed?: () => Promise<FetchedFeed>
      }
    | { choices: FeedChoice[] }

/** Feed discovery: finds a site's feeds from the address of any of its pages. */
export interface FeedPages {
    /**
     * `link` itself when it is a feed, or when only loading it can say what is
     * wrong with it; else the feeds of the page it opens. Throws `NoFeedFound`.
     */
    feedsAt(link: string): Promise<FoundFeeds>
}
