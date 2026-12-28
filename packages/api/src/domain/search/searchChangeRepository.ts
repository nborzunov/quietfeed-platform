/** A Post whose search copy may be out of date, as of one revision of it. */
export type SearchChange = { postId: string; revision: number }

export type SearchBacklog = {
    waiting: number
    /** Changes Elasticsearch refused, which wait for an edit or a rebuild. */
    rejected: number
    /** How long the oldest waiting change has waited; 0 with none. */
    oldestSeconds: number
}

/**
 * The Posts search has to catch up with. Storing, editing or erasing a Post
 * records it in the same transaction, so nothing here adds one. A Post has at
 * most one change: a later write replaces its revision, and `forget` and
 * `reject` leave a Post alone that changed after the revision they name.
 */
export interface SearchChangeRepository {
    /** The oldest changes Elasticsearch has not refused. */
    waiting(limit: number): Promise<SearchChange[]>
    /** The search copies are up to date with these. */
    forget(changes: SearchChange[]): Promise<void>
    /** Elasticsearch refused these Posts' content. */
    reject(changes: SearchChange[]): Promise<void>
    /** Refused changes wait again, for an index that may accept them. */
    retryRejected(): Promise<void>
    backlog(): Promise<SearchBacklog>
}
