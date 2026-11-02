import type { Source } from "../../domain/sources/source.js";
import type { SourceRepository } from "../../domain/sources/sourceRepository.js";

export class InMemorySourceRepository implements SourceRepository {
    sources: Map<string, Source> = new Map();

    async list(): Promise<Source[]> {
        return [...this.sources.values()]
    }

    async findByLink(rssLink: string): Promise<Source | null> {
        return this.sources.get(rssLink) || null;
    }

    async create(source: Source): Promise<void> {
        if (this.sources.has(source.rssLink)) return
        this.sources.set(source.rssLink, source);
    }

    async update(source: Source): Promise<void> {
        if (!this.sources.has(source.rssLink)) {
            throw new Error("Cannot update a source that has not been created")
        }
        this.sources.set(source.rssLink, source);
    }

}