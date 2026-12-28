import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { onlyIfChanged, readIfChanged } from "./onlyIfChanged.js"

/** A site whose addresses each have a version, their ETag. */
function site(versions: Record<string, string>, withoutEtag: string[] = []) {
    const asked: string[] = []
    const send = onlyIfChanged(async (input, init) => {
        const url = String(input)
        const etag = versions[url]!
        const same = new Headers(init?.headers).get("if-none-match") === etag
        asked.push(`${url} ${same ? 304 : 200}`)
        if (same) return new Response(null, { status: 304 })
        return new Response(etag, {
            headers: withoutEtag.includes(url) ? {} : { etag },
        })
    })
    /** Like the Source transport, which refuses anything but a whole answer. */
    const page = async (url: string) => {
        const response = await send(url)
        if (!response.ok)
            throw new SourceUnavailable("no", undefined, false, response.status)
        return response.text()
    }
    return { versions, asked, page }
}

const [A, B] = ["https://a.example/1", "https://a.example/2"]

test("a Source whose addresses all say nothing changed is not read", async () => {
    const { asked, page } = site({ [A]: "a1", [B]: "b1" })
    const read = () => Promise.all([page(A), page(B)])
    const first = await readIfChanged([], read)
    assert.deepEqual(first.value, ["a1", "b1"])
    const again = await readIfChanged(first.validators, read)
    assert.equal(again.value, undefined)
    assert.deepEqual(again.validators, first.validators)
    assert.deepEqual(asked.slice(2), [`${A} 304`, `${B} 304`])
})

test("when one address changed, the Source is read whole, asking twice only for the others", async () => {
    const { versions, asked, page } = site({ [A]: "a1", [B]: "b1" })
    const read = () => Promise.all([page(A), page(B)])
    const { validators } = await readIfChanged([], read)
    versions[B] = "b2"
    asked.length = 0
    const changed = await readIfChanged(validators, read)
    assert.deepEqual(changed.value, ["a1", "b2"])
    assert.deepEqual(asked, [`${A} 304`, `${B} 200`, `${A} 200`])
    assert.deepEqual(
        new Set(changed.validators.map((entry) => entry.etag)),
        new Set(["a1", "b2"]),
    )
})

test("a reader that goes on without a part gives no half-read Source", async () => {
    const { versions, page } = site({ [A]: "a1", [B]: "b1" })
    const read = async () => [await page(A), await page(B).catch(() => "none")]
    const { validators } = await readIfChanged([], read)
    versions[A] = "a2"
    const { value } = await readIfChanged(validators, read)
    assert.deepEqual(value, ["a2", "b1"])
})

test("a Source with an address that cannot be asked this way is always read whole", async () => {
    const { page } = site({ [A]: "a1", [B]: "b1" }, [B])
    const read = () => Promise.all([page(A), page(B)])
    assert.deepEqual((await readIfChanged([], read)).validators, [])
})

test("a failure stays the reader's own failure", async () => {
    const failure = new SourceUnavailable("down", undefined, false, 500)
    const failing = () => Promise.reject(failure)
    await assert.rejects(readIfChanged([], failing), failure)
})

test("a Source read by a question that follows a page is never skipped for that page's sake", async () => {
    const send = onlyIfChanged(async (_input, init) =>
        new Headers(init?.headers).has("if-none-match")
            ? new Response(null, { status: 304 })
            : new Response("id", { headers: { etag: "e" } }),
    )
    const asks = async () => {
        await send(A)
        return (await send(B, { method: "POST" })).text()
    }
    assert.deepEqual((await readIfChanged([], asks)).validators, [])
    // A token asked for first says nothing about the pages after it.
    const token = async () => {
        await send(B, { method: "POST" })
        return (await send(A)).text()
    }
    assert.equal((await readIfChanged([], token)).validators.length, 1)
})
