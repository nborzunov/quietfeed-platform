import type { Source } from "./source.js"

export interface SourceRepository {
    findByLink(rssLink: string): Promise<Source | null>
    save(source: Source): Promise<void>
  }