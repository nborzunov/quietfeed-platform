import assert from "node:assert/strict"
import { test } from "node:test"
import { postSearchRequest } from "./postSearchRequest.js"

test("marking matches never looks at what the reader may see", () => {
    // Elasticsearch would check the whole list again for every hit: with 50,000
    // saved Posts a search took over a second instead of 54 ms.
    const { highlight, query } = postSearchRequest(
        {
            terms: {
                words: ["battery"],
                phrases: [],
                excluded: { words: ["car"], phrases: [] },
            },
            order: "best",
            titlesOnly: false,
            similar: false,
        },
        { rssLinks: ["https://a.example/feed"], postIds: ["saved-post"] },
        { limit: 5 },
    )
    assert.match(JSON.stringify(query), /a\.example.*saved-post/)
    const marking = JSON.stringify(
        (highlight as { highlight_query?: object }).highlight_query,
    )
    assert.match(marking, /battery/)
    assert.doesNotMatch(marking, /a\.example|saved-post/)
})
