import assert from "node:assert/strict"
import { Source } from "../../domain/sources/source.js"
import { PAST, source, storageScenario } from "./storageScenario.js"

storageScenario(
    "neighbours are readable when the last attempt of one tried lately worked",
    async ({ open, link }) => {
        const own = link("own")
        const pattern = `${link("a_b")}/*`
        const at = PAST.getTime()
        const tried = (rssLink: string, attemptAt: number, error?: string) =>
            new Source({
                rssLink,
                lastFetchAt: PAST,
                refreshState: { attemptAt, error },
            })
        const storage = await open({
            sources: [
                tried(own, at),
                // `_` is no wildcard, and a Source never tried says nothing.
                tried(`${link("axb")}/1`, at),
                source(`${link("a_b")}/new`),
            ],
        })
        const readable = (rssLink = own, since = at - 1) =>
            storage.sources.neighboursReadable(
                rssLink,
                [pattern],
                new Date(since),
            )
        assert.equal(await readable(), undefined)

        const failed = `${link("a_b")}/failed`
        await storage.sources.save(tried(failed, at, "Provider answered 403"))
        assert.equal(await readable(), false)
        assert.equal(await readable(failed), undefined)
        assert.equal(await readable(own, at), undefined)

        await storage.sources.save(tried(`${link("a_b")}/good`, at))
        assert.equal(await readable(), true)
    },
)
