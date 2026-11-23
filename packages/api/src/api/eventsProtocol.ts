/*
 * Wire protocol of `GET /events`, shared with the web client (it imports these
 * types, so this module must not import server code).
 */

export const EVENTS_PATH = "/events"

/** Frame names besides the bus events. */
export const READY_FRAME = "ready"
export const HEARTBEAT_FRAME = "heartbeat"

/**
 * First frame of every stream. `resync` is true when the client resumes
 * (sent `Last-Event-ID`): the bus keeps no history, so events published while
 * it was away are lost and it must refetch its state instead of expecting a
 * replay.
 */
export type ReadyMessage = { resync: boolean; heartbeatMs: number }
