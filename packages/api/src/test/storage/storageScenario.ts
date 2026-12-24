import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import {
    testStorage,
    type StoredState,
    type TestStorage,
} from "../support/testStorage.js"

export type Scenario = {
    /** Storage that holds the given state. */
    open(state?: StoredState): Promise<TestStorage>
    /** An id no other scenario uses. */
    id(name: string): string
    /** A Source address no other scenario uses. */
    link(name: string): string
}

/** One thing callers rely on the repositories to do. */
export function storageScenario(
    name: string,
    run: (scenario: Scenario) => Promise<void>,
) {
    test(name, () => {
        const unique = randomUUID()
        return run({
            open: (state) => testStorage(state),
            id: (name) => `${unique}-${name}`,
            link: (name) => `https://example.com/${unique}/${name}.xml`,
        })
    })
}

/** Before every scenario's own writes. */
export const PAST = new Date("2026-11-01T12:00:00.000Z")
export const hoursAfter = (time: Date, hours: number) =>
    new Date(time.getTime() + hours * 60 * 60 * 1000)

export const source = (rssLink: string) =>
    new Source({ rssLink, title: "Source", lastFetchAt: PAST })

export const post = (id: string, rssLink: string, fields: Partial<Post> = {}) =>
    new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: "https://example.com/post",
        content: "content",
        contentSnippet: "snippet",
        summary: "summary",
        ...fields,
    })
