export const poolConfig = {
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
}

/**
 * Refreshes one instance runs at once. Each keeps one connection while it
 * waits for the other site, or for another instance to finish the same Source
 * (`DatabaseHandle.withLock`); all its queries use that one. The rest of the
 * pool stays free for everything else. Neither readers nor the scheduled crawl
 * can take every turn, so neither waits for the other to end.
 */
export const refreshConnections = { total: 12, readers: 10, automatic: 8 }
