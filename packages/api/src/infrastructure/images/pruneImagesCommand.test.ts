import assert from "node:assert/strict"
import { test } from "node:test"
import { pruneImagesCommand } from "./pruneImagesCommand.js"

test("with object storage off the cleanup does nothing and never connects (#80)", async () => {
    const lines: string[] = []
    const result = await pruneImagesCommand(
        {
            // Unreachable on purpose: connecting would fail the test.
            DATABASE_URL: "postgres://nobody@127.0.0.1:1/none",
            IMAGE_BUCKET_REGION: "us-east-1",
            IMAGE_BUCKET_FORCE_PATH_STYLE: "false",
        },
        (line) => lines.push(line),
    )
    assert.equal(result, "off")
    assert.match(lines.join("\n"), /object storage is off/i)
})
