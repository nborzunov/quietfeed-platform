import type { Source } from "../../domain/sources/source.js";
import type { SourceRepository } from "../../domain/sources/sourceRepository.js";

export class InMemorySourceRepository implements SourceRepository {
    sources: Map<string, Source> = new Map();
    async findByLink(rssLink: string): Promise<Source | null> {
        return this.sources.get(rssLink) || null;
    }
    async save(source: Source): Promise<void> {
        if(this.sources.has(source.rssLink)) {
            // expected result: another user has already created this source
            return
        }
        this.sources.set(source.rssLink, source);
    }

}