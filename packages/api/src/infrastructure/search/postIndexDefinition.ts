import { createHash } from "node:crypto"

const steps = ["lowercase", "asciifolding"]

/** One text field, by word form and (`.exact`) as written. */
const searchedText = {
    type: "text",
    analyzer: "post_text",
    fields: { exact: { type: "text", analyzer: "post_exact" } },
}

/** Keeps where each word is, so marking matches in a long text doesn't read it all again. */
const longText = {
    ...searchedText,
    index_options: "offsets",
    fields: {
        exact: { ...searchedText.fields.exact, index_options: "offsets" },
    },
}

const definition = {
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
            content: longText,
            sortAt: { type: "date" },
        },
    },
}

/** Changes with the definition. An index keeps the one it was built with. */
export const definitionVersion = createHash("sha256")
    .update(JSON.stringify(definition))
    .digest("hex")
    .slice(0, 12)

/**
 * How Posts are stored for search (`PostDocument`). Only a rebuild applies a
 * change here (`pnpm --filter api search:rebuild`); until then the search job
 * reports the index as outdated.
 */
export const postIndexDefinition = {
    ...definition,
    mappings: { ...definition.mappings, _meta: { version: definitionVersion } },
}
