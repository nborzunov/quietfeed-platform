import {
    SearchUnavailable,
    type PostSearchIndex,
} from "../../domain/search/postSearchIndex.js"
import type { Config } from "../config/configPlugin.js"
import { ElasticsearchClient } from "./elasticsearchClient.js"
import { ElasticsearchPostIndex } from "./elasticsearchPostIndex.js"

type SearchConfig = Pick<
    Config,
    "ELASTICSEARCH_URL" | "ELASTICSEARCH_USERNAME" | "ELASTICSEARCH_PASSWORD"
>

/** The search index, or undefined when `ELASTICSEARCH_URL` is not set. */
export function postIndexFromConfig(
    config: SearchConfig,
): ElasticsearchPostIndex | undefined {
    const url = config.ELASTICSEARCH_URL?.trim()
    if (!url) return undefined
    return new ElasticsearchPostIndex(
        new ElasticsearchClient({
            url,
            username: config.ELASTICSEARCH_USERNAME,
            password: config.ELASTICSEARCH_PASSWORD,
        }),
    )
}

/** Stands in for the index when there is none. */
export const noPostIndex: PostSearchIndex = {
    async search() {
        throw new SearchUnavailable("ELASTICSEARCH_URL is not set")
    },
}
