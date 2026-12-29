/**
 * Seed rows for every table in the user data inventory, from the point of view of
 * `owner` (the account being exported or erased):
 * - `owner`: rows only the owner's export contains and erasure removes.
 * - `shared`: rows the owner's export contains but erasure keeps (another user needs them).
 * - `other`: rows the owner's export never contains and erasure never touches.
 *
 * Tables kept on erasure (`retained`) hold no account data and only have `shared` rows.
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

function sourceHistory(rssLink: string) {
    return {
        rssLink,
        state: "complete",
        pages: 1,
        loaded: 1,
        startedAt: at,
        updatedAt: at,
    }
}

function pushDevice(id: string, userId: string) {
    return {
        id,
        userId,
        endpoint: `https://push.example.com/${id}`,
        p256dh: "public-key",
        auth: "secret",
        browser: "Firefox",
        os: "Linux",
        createdAt: at,
    }
}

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
        pubDate: at,
        content: `<p>${id}</p>`,
        contentSnippet: id,
        summary: id,
        imageUrl: null,
        discoveredAt: at,
    }
}

export function accountFixtures(
    ids: AccountFixtureIds,
): Record<string, AccountFixture> {
    const p = (name: string) => `${ids.owner}-${name}`
    return {
        users: {
            owner: [
                {
                    id: ids.owner,
                    email: ids.ownerEmail,
                    createdAt: at,
                    shortcuts: { "post.next": "n", "nav.newPosts": "g n" },
                },
            ],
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
        source_histories: {
            owner: [sourceHistory(ids.ownerOnlySource)],
            shared: [sourceHistory(ids.sharedSource)],
            other: [sourceHistory(ids.otherOnlySource)],
        },
        notice_leases: {
            owner: [],
            shared: [
                {
                    rssLink: `https://${p("noticed")}.example`,
                    address: p("address"),
                    secret: "secret",
                    askAt: later,
                },
            ],
            other: [],
        },
        site_waits: {
            owner: [],
            shared: [{ site: `${p("waiting")}.example`, until: later }],
            other: [],
        },
        platform_refreshes: {
            owner: [],
            shared: [
                {
                    hour: at,
                    platform: p("telegram"),
                    result: "blocked",
                    refreshes: 2,
                },
            ],
            other: [],
        },
        platform_alerts: {
            owner: [],
            shared: [{ platform: p("telegram"), alertedAt: at }],
            other: [],
        },
        posts: {
            owner: [post(p("owner-only-post"), ids.ownerOnlySource)],
            shared: [
                post(p("shared-post"), ids.sharedSource),
                post(p("shared-via-removed-post"), ids.sharedViaRemovedSource),
            ],
            other: [post(p("other-only-post"), ids.otherOnlySource)],
        },
        import_runs: {
            owner: [
                {
                    id: p("owner-import"),
                    userId: ids.owner,
                    round: 1,
                    startedAt: at,
                    finishedAt: later,
                },
            ],
            shared: [],
            other: [
                { id: p("other-import"), userId: ids.other, startedAt: at },
            ],
        },
        import_entries: {
            owner: [
                {
                    runId: p("owner-import"),
                    position: 0,
                    link: ids.ownerOnlySource,
                    title: "Owner only",
                    topicId: p("owner-tech"),
                    outcome: "failed",
                    error: "source-unavailable",
                },
            ],
            shared: [],
            other: [
                {
                    runId: p("other-import"),
                    position: 0,
                    link: ids.otherOnlySource,
                },
            ],
        },
        topics: {
            owner: [
                topic(p("owner-tech"), ids.owner, null, "Tech"),
                topic(
                    p("owner-code"),
                    ids.owner,
                    p("owner-tech"),
                    "Programming",
                ),
            ],
            shared: [],
            other: [topic(p("other-tech"), ids.other, null, "Tech")],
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
                    hideShorts: true,
                    topicId: p("owner-code"),
                    position: 1,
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
                    topicId: p("other-tech"),
                    position: 0,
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
        mute_rules: {
            owner: [
                {
                    id: p("owner-rule"),
                    userId: ids.owner,
                    phrase: "giveaway",
                    field: "title",
                    scope: "subscription",
                    rssLink: ids.sharedSource,
                    createdAt: at,
                },
            ],
            shared: [],
            other: [
                {
                    id: p("other-rule"),
                    userId: ids.other,
                    phrase: "live",
                    field: "titleAndText",
                    scope: "all",
                    createdAt: at,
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
                    mutedAt: later,
                    muteReason: "rule",
                    muteRuleId: p("owner-rule"),
                },
                {
                    userId: ids.owner,
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                    readState: "unread",
                    favoriteAt: null,
                    laterAt: later,
                    playbackPosition: 95,
                    playbackDuration: 1800,
                    playbackUpdatedAt: later,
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
        digests: {
            owner: [digest(p("owner-digest"), ids.owner)],
            shared: [],
            other: [digest(p("other-digest"), ids.other)],
        },
        digest_posts: {
            owner: [
                {
                    digestId: p("owner-digest"),
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                    position: 0,
                },
                {
                    digestId: p("owner-digest"),
                    postId: p("owner-only-post"),
                    rssLink: ids.ownerOnlySource,
                    position: 1,
                },
            ],
            shared: [],
            other: [
                {
                    digestId: p("other-digest"),
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                    position: 0,
                },
            ],
        },
        notification_sequences: {
            owner: [{ userId: ids.owner, sequence: 1 }],
            shared: [],
            other: [{ userId: ids.other, sequence: 1 }],
        },
        notifications: {
            owner: [
                {
                    ...notification(p("owner-new-post"), ids.owner),
                    type: "new_post",
                    dedupeKey: `new_post:${p("owner-only-post")}`,
                    postId: p("owner-only-post"),
                    rssLink: ids.ownerOnlySource,
                },
                {
                    ...notification(p("owner-burst"), ids.owner),
                    type: "new_posts_burst",
                    dedupeKey: `new_posts_burst:${p("shared-post")}`,
                    rssLink: ids.sharedSource,
                    payload: { postIds: ["a", "b", "c", "d"] },
                },
                {
                    ...notification(p("owner-digest-ready"), ids.owner),
                    type: "digest",
                    dedupeKey: `digest:${p("owner-digest")}`,
                    digestId: p("owner-digest"),
                    payload: { postCount: 2, titles: ["One", "Two"] },
                },
            ],
            shared: [],
            other: [
                {
                    ...notification(p("other-new-post"), ids.other),
                    type: "new_post",
                    dedupeKey: `new_post:${p("shared-post")}`,
                    postId: p("shared-post"),
                    rssLink: ids.sharedSource,
                },
            ],
        },
        email_deliveries: {
            owner: [
                {
                    ...delivery(p("owner-post-email"), ids.owner),
                    notificationId: p("owner-new-post"),
                },
                {
                    ...delivery(p("owner-digest-email"), ids.owner),
                    digestId: p("owner-digest"),
                },
            ],
            shared: [],
            other: [
                {
                    ...delivery(p("other-post-email"), ids.other),
                    notificationId: p("other-new-post"),
                },
            ],
        },
        push_devices: {
            owner: [pushDevice(p("owner-browser"), ids.owner)],
            shared: [],
            other: [pushDevice(p("other-browser"), ids.other)],
        },
        image_assets: {
            owner: [],
            shared: [
                {
                    originUrlHash: p("image-hash"),
                    originUrl: `https://images.example.com/${ids.owner}.png`,
                    contentHash: null,
                    variants: {},
                    status: "pending",
                    attempts: 0,
                    lastError: null,
                    createdAt: at,
                    updatedAt: at,
                },
            ],
            other: [],
        },
        image_object_deletions: {
            owner: [],
            shared: [
                {
                    key: `images/${p("image-hash")}/original.png`,
                    createdAt: at,
                },
            ],
            other: [],
        },
        search_index_changes: {
            owner: [],
            shared: [{ postId: p("post-erased-earlier"), changedAt: at }],
            other: [],
        },
    }
}

function topic(
    id: string,
    userId: string,
    parentId: string | null,
    name: string,
) {
    return { id, userId, parentId, name, position: 0, createdAt: at }
}

function digest(id: string, userId: string) {
    return {
        id,
        userId,
        frequency: "daily",
        periodStart: at,
        periodEnd: later,
        createdAt: later,
    }
}

function notification(id: string, userId: string) {
    return {
        id,
        userId,
        postId: null,
        rssLink: null,
        digestId: null,
        payload: {},
        readAt: null,
        createdAt: later,
    }
}

function delivery(id: string, userId: string) {
    return {
        id,
        userId,
        notificationId: null,
        digestId: null,
        status: "pending",
        attempts: 0,
        lastError: null,
        createdAt: later,
        updatedAt: later,
        sentAt: null,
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
