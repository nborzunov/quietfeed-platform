import type { Source } from "./source.js"

export interface SourceRepository {
    list(): Promise<Source[]>
    findByLink(rssLink: string): Promise<Source | null>
    create(source: Source): Promise<void>
    update(source: Source): Promise<void>
}