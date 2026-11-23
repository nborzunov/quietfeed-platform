/**
 * Seed rows for every table in the user data inventory, from the point of view of
 * `owner` (the account being exported or erased):
 * - `owner`: rows only the owner's export contains and erasure removes.
 * - `shared`: rows the owner's export contains but erasure keeps (another user needs them).
 * - `other`: rows the owner's export never contains and erasure never touches.
 *
 * Rows are inserted in inventory order, so parents exist before children.
 * Adding a table to the inventory requires adding its fixture here.
 */
export type AccountFixture = {
    owner: Record<string, unknown>[]
    shared: Record<string, unknown>[]
    other: Record<string, unknown>[]
}

export type AccountFixtureIds = ReturnType<typeof accountFixtureIds>

export function accountFixtureIds(run: string) {
    return {
        owner: `owner-${run}`,
        other: `other-${run}`,
        ownerEmail: `owner-${run}@example.com`,
        otherEmail: `other-${run}@example.com`,
        /** Only the owner ever subscribed, and that Subscription was removed. */
        ownerOnlySource: `https://example.com/${run}/owner-only.xml`,
        sharedSource: `https://example.com/${run}/shared.xml`,
        /** Shared only through the other user's removed Subscription: still kept. */
        sharedViaRemovedSource: `https://example.com/${run}/shared-via-removed.xml`,
        otherOnlySource: `https://example.com/${run}/other-only.xml`,
    }
}

const at = new Date("2026-11-01T10:00:00.000Z")
const later = new Date("2026-11-02T10:00:00.000Z")

function source(rssLink: string, title: string) {
    return {
        rssLink,
        title,
        kind: "posts",
        imageUrl: null,
        refreshState: null,
        lastFetchAt: at,
    }
}

function post(id: string, rssLink: string) {
    return {
        id,
        rssLink,
        title: `Post ${id}`,
        link: `https://example.com/posts/${id}`,
        pubDate: at.toISOString(),
        content: `<p>${id}</p>`,
        contentSnippet: id,
        summary: id,
        imageUrl: null,
    }
}

export function accountFixtures(
    ids: AccountFixtureIds,
): Record<string, AccountFixture> {
    const p = (name: string) => `${ids.owner}-${name}`
    return {
        users: {
            owner: [{ id: ids.owner, email: ids.ownerEmail, createdAt: at }],
            shared: [],
            other: [{ id: ids.other, email: ids.otherEmail, createdAt: at }],
        },
        sessions: {
            owner: [
                {
                    tokenHash: p("owner-token"),
                    userId: ids.owner,
                    expiresAt: later,
                },
            ],
            shared: [],
            other: [
                {
                    tokenHash: p("other-token"),
                    userId: ids.other,
                    expiresAt: later,
                },
            ],
        },
        sign_in_codes: {
            owner: [signInCode(p("owner-code"), ids.ownerEmail)],
            shared: [],
            other: [signInCode(p("other-code"), ids.otherEmail)],
        },
        sources: {
            owner: [source(ids.ownerOnlySource, "Owner only")],
            shared: [
                source(ids.sharedSource, "Shared"),
                source(ids.sharedViaRemovedSource, "Shared via removed"),
            ],
            other: [source(ids.otherOnlySource, "Other only")],
        },
        posts: {
            owner: [post(p("owner-only-post"), ids.ownerOnlySource)],
            shared: [
                post(p("shared-post"), ids.sharedSource),
                post(p("shared-via-removed-post"), ids.sharedViaRemovedSource),
            ],
            other: [post(p("other-only-post"), ids.otherOnlySource)],
        },
        subscriptions: {
            owner: [
                {
                    userId: ids.owner,
                    rssLink: ids.ownerOnlySource,
                    subscribedAt: at,
                    removedAt: later,
                },
                {
                    userId: ids.owner,
                    rssLink: ids.sharedSource,
                    subscribedAt: at,
                    removedAt: null,
                },
                {
                    userId: ids.owner,
                    rssLink: ids.sharedViaRemovedSource,
                    subscribedAt: at,
                    removedAt: null,
                },
            ],
            shared: [],
            other: [
                {
                    userId: ids.other,
                    rssLink: ids.sharedSource,
                    subscribedAt: at,
                    removedAt: null,
                },
                {
                    userId: ids.other,
                    rssLink: ids.otherOnlySource,
                    subscribedAt: at,
                    removedAt: null,
                },
                {
                    userId: ids.other,
                    rssLink: ids.sharedViaRemovedSource,
                    subscribedAt: at,
                    removedAt: later,
                },
            ],
        },
        user_posts: {
            owner: [
                {
                    userId: ids.owner,
                    postId: p("owner-only-post"),
                    rssLink: ids.ownerOnlySource,
                    readState: "read",
                    favoriteAt: later,
                    laterAt: null,
                },
                {
                    userId: ids.owner,
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                    readState: "unread",
                    favoriteAt: null,
                    laterAt: later,
                },
            ],
            shared: [],
            other: [
                {
                    userId: ids.other,
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                    readState: "read",
                    favoriteAt: null,
                    laterAt: null,
                },
            ],
        },
    }
}

function signInCode(id: string, email: string) {
    return {
        id,
        email,
        codeHash: `${id}-hash`,
        expiresAt: later,
        attempts: 0,
        createdAt: at,
        usedAt: null,
    }
}
