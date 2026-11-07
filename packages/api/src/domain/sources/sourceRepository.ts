import type { Source } from "./source.js"

export interface SourceRepository {
    list(): Promise<Source[]>
    listByLinks(rssLinks: string[]): Promise<Source[]>
    findByLink(rssLink: string): Promise<Source | null>
    save(source: Source): Promise<void>
}
