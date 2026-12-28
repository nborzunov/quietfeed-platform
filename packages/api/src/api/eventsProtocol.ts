/*
 * Wire protocol of `GET /events`, shared with the web client (it imports these
 * types, so this module must not import server code).
 */

export const EVENTS_PATH = "/events"

/** Frame names besides the bus events. */
export const READY_FRAME = "ready"
export const HEARTBEAT_FRAME = "heartbeat"

/**
 * Says that every later event reaches this stream. The bus keeps no history,
 * so whatever the client loaded before this frame may be out of date and it
 * must refetch its state instead of expecting a replay. `resync` is true when
 * the client resumes (sent `Last-Event-ID`).
 */
export type ReadyMessage = { resync: boolean; heartbeatMs: number }
