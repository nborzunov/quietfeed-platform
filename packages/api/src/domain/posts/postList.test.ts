import assert from "node:assert/strict"
import { test } from "node:test"
import {
    CannotMarkListRead,
    comparePostListEntries,
    InvalidPostList,
    isInPostList,
    markAllAsRead,
    POST_PAGE_SIZE,
    postList,
    positionOf,
    type PostListEntry,
} from "./postList.js"

const entry = (
    patch: Partial<PostListEntry> & { id: string },
): PostListEntry => ({
    rssLink: "https://example.com/a.xml",
    title: patch.id,
    read: false,
    subscribed: true,
    ...patch,
})

test("pages hold 50 Posts", () => {
    assert.equal(POST_PAGE_SIZE, 50)
})

test("New posts lists unread Posts from active Subscriptions only", () => {
    const list = postList({ userId: "u", scope: { list: "new" } })
    assert.equal(list.filters.unreadOnly, true)
    assert.equal(isInPostList(list, entry({ id: "unread" })), true)
    assert.equal(isInPostList(list, entry({ id: "read", read: true })), false)
    assert.equal(
        isInPostList(list, entry({ id: "unfollowed", subscribed: false })),
        false,
    )
})

test("a Subscription lists its own Posts, read or unread", () => {
    const list = postList({
        userId: "u",
        scope: { list: "subscription", rssLink: "https://example.com/a.xml" },
    })
    assert.equal(isInPostList(list, entry({ id: "read", read: true })), true)
    assert.equal(
        isInPostList(
            list,
            entry({ id: "other", rssLink: "https://example.com/b.xml" }),
        ),
        false,
    )
})

test("collections keep Posts after unsubscribing", () => {
    const favorites = postList({ userId: "u", scope: { list: "favorite" } })
    const later = postList({ userId: "u", scope: { list: "later" } })
    const kept = entry({
        id: "kept",
        subscribed: false,
        read: true,
        favoriteAt: new Date(1),
        laterAt: new Date(2),
    })
    assert.equal(isInPostList(favorites, kept), true)
    assert.equal(isInPostList(later, kept), true)
    assert.equal(isInPostList(favorites, entry({ id: "plain" })), false)
    assert.equal(favorites.order, "newest", "publication time by default")
    assert.equal(later.order, "newest")
})

test("Kind, title search and Favorites only filter a list", () => {
    const list = postList({
        userId: "u",
        scope: { list: "new" },
        filters: { kind: "posts", search: "  Rust  ", favoritesOnly: true },
    })
    assert.equal(list.filters.search, "Rust")
    const match = entry({
        id: "match",
        title: "Learning rust",
        kind: undefined,
        favoriteAt: new Date(1),
    })
    assert.equal(isInPostList(list, match), true, "no Kind counts as Posts")
    assert.equal(
        isInPostList(list, { ...match, kind: "video" }),
        false,
        "another Kind",
    )
    assert.equal(
        isInPostList(list, { ...match, title: "Go" }),
        false,
        "title search",
    )
    assert.equal(
        isInPostList(list, { ...match, favoriteAt: undefined }),
        false,
        "Favorites only",
    )
})

test("an empty search does not filter and an order must fit the list", () => {
    assert.equal(
        postList({
            userId: "u",
            scope: { list: "new" },
            filters: { search: " " },
        }).filters.search,
        undefined,
    )
    assert.throws(
        () =>
            postList({
                userId: "u",
                scope: { list: "new" },
                order: "favorited-newest",
            }),
        InvalidPostList,
    )
    assert.throws(
        () =>
            postList({
                userId: "u",
                scope: { list: "favorite" },
                order: "added-newest",
            }),
        InvalidPostList,
    )
})

test("Posts sort by publication time and id; undated Posts come last when newest first", () => {
    const list = postList({ userId: "u", scope: { list: "new" } })
    const items = [
        entry({ id: "undated" }),
        entry({ id: "b", publishedAt: new Date("2024-06-01") }),
        entry({ id: "c", publishedAt: new Date("2024-06-01") }),
        entry({ id: "new", publishedAt: new Date("2024-07-01") }),
    ]
    const compare = comparePostListEntries(list.order)
    assert.deepEqual(
        items.toSorted(compare).map((item) => item.id),
        ["new", "c", "b", "undated"],
    )
    const oldest = comparePostListEntries("oldest")
    assert.deepEqual(
        items.toSorted(oldest).map((item) => item.id),
        ["undated", "b", "c", "new"],
    )
    assert.deepEqual(positionOf(list.order, items[0]!), {
        at: null,
        id: "undated",
    })
})

test("Mark all as read covers New posts and a Subscription after their filters, never a collection", () => {
    const foundBefore = new Date("2026-11-28T10:00:00Z")
    const list = postList({
        userId: "u",
        scope: { list: "subscription", rssLink: "https://example.com/a.xml" },
        filters: { search: "rust" },
    })
    const marking = markAllAsRead(list, foundBefore)
    assert.equal(marking.list.filters.unreadOnly, true)
    assert.equal(marking.list.filters.search, "rust")
    assert.equal(marking.covers(entry({ id: "legacy", title: "rust" })), true)
    assert.equal(
        marking.covers(
            entry({ id: "seen", title: "rust", discoveredAt: foundBefore }),
        ),
        true,
    )
    assert.equal(
        marking.covers(
            entry({
                id: "after",
                title: "rust",
                discoveredAt: new Date(foundBefore.getTime() + 1),
            }),
        ),
        false,
        "found after the list loaded",
    )
    assert.equal(marking.covers(entry({ id: "go", title: "go" })), false)
    assert.throws(
        () =>
            markAllAsRead(
                postList({ userId: "u", scope: { list: "later" } }),
                foundBefore,
            ),
        CannotMarkListRead,
    )
})

test("a Topic lists the Posts of every Subscription under it, read ones too, and Mark all as read covers its unread ones", () => {
    const list = postList({
        userId: "u",
        scope: {
            list: "topic",
            topicId: "tech",
            rssLinks: [
                "https://example.com/a.xml",
                "https://example.com/b.xml",
            ],
        },
    })
    // Owner, 2026-12-08: a Topic shows read Posts too, like a Subscription.
    assert.equal(list.filters.unreadOnly, false)
    assert.equal(isInPostList(list, entry({ id: "read", read: true })), true)
    const unreadOnly = postList({
        userId: "u",
        scope: list.scope,
        filters: { unreadOnly: true },
    })
    assert.equal(
        isInPostList(unreadOnly, entry({ id: "read", read: true })),
        false,
    )
    assert.equal(
        isInPostList(
            list,
            entry({ id: "b", rssLink: "https://example.com/b.xml" }),
        ),
        true,
    )
    assert.equal(
        isInPostList(
            list,
            entry({ id: "outside", rssLink: "https://example.com/c.xml" }),
        ),
        false,
    )
    assert.equal(
        isInPostList(list, entry({ id: "unfollowed", subscribed: false })),
        false,
    )
    const cutoff = new Date("2026-11-28T10:00:00Z")
    const marking = markAllAsRead(list, cutoff)
    assert.equal(marking.covers(entry({ id: "unread" })), true)
    assert.equal(marking.covers(entry({ id: "read", read: true })), false)
})
