const steps = ["lowercase", "asciifolding"]

/** One text field, by word form and (`.exact`) as written. */
const searchedText = {
    type: "text",
    analyzer: "post_text",
    fields: { exact: { type: "text", analyzer: "post_exact" } },
}

/**
 * How Posts are stored for search (`PostDocument`). Only a rebuild applies a
 * change here: `pnpm --filter api search:rebuild`.
 */
export const postIndexDefinition = {
    settings: {
        number_of_shards: 1,
        number_of_replicas: 0,
        analysis: {
            char_filter: {
                yo: { type: "mapping", mappings: ["ё=>е", "Ё=>Е"] },
            },
            filter: {
                english_forms: { type: "stemmer", language: "english" },
                russian_forms: { type: "stemmer", language: "russian" },
            },
            analyzer: {
                post_text: {
                    type: "custom",
                    char_filter: ["yo"],
                    tokenizer: "standard",
                    filter: [...steps, "english_forms", "russian_forms"],
                },
                post_exact: {
                    type: "custom",
                    char_filter: ["yo"],
                    tokenizer: "standard",
                    filter: steps,
                },
            },
        },
    },
    mappings: {
        dynamic: "strict",
        properties: {
            id: { type: "keyword" },
            rssLink: { type: "keyword" },
            title: searchedText,
            content: searchedText,
            sortAt: { type: "date" },
        },
    },
}
