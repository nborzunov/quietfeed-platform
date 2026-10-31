export class Source {
    rssLink: string = ""; // primary key since rss links are supposed to be unique for sources
    title?: string = ""; // empty when there were no first fetch
    lastFetchAt?: Date;
}