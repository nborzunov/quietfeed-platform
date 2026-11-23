/** The reader opened on one Post (raw links resolve like the app's compact keys). */
export function postPath(rssLink: string, postId: string): string {
    return `/?${new URLSearchParams({ source: rssLink, post: postId })}`
}

/** The reader opened on one Source with the Unread filter on (`readerHref({unread: true})`). */
export function unreadSourcePath(rssLink: string): string {
    return `/?${new URLSearchParams({ source: rssLink, unread: "1" })}`
}

/** One Digest's page. */
export function digestPath(digestId: string): string {
    return `/digests/${encodeURIComponent(digestId)}`
}
