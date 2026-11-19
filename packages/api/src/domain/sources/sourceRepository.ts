import type { Source } from "./source.js"

export interface SourceRepository {
    serializeRefresh?<T>(
        rssLink: string,
        work: (overlapped?: boolean) => Promise<T>,
    ): Promise<T>
    list(): Promise<Source[]>
    listByLinks(rssLinks: string[]): Promise<Source[]>
    findByLink(rssLink: string): Promise<Source | null>
    save(source: Source): Promise<void>
}
