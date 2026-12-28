import type { PushDevice } from "./pushDevice.js"

/**
 * A gone browser is one its push service gave up on (404 or 410). Only
 * `listGoneByUser` and `listWithGone` still answer with it: the browser may have a new address,
 * and must not take this for its reader having removed it.
 */
export interface PushDeviceRepository {
    /**
     * Stores the browser. One already known by its endpoint keeps its id and
     * takes the new account, keys, names and time, and is no longer gone.
     * Throws `MissingUser` for an erased account.
     */
    save(device: PushDevice): Promise<PushDevice>
    find(id: string): Promise<PushDevice | null>
    /** Newest first. */
    listByUser(userId: string): Promise<PushDevice[]>
    /** Every browser of these users, in no order. */
    listByUsers(userIds: string[]): Promise<PushDevice[]>
    /** Only the user's own; removing one that is gone does nothing. */
    delete(userId: string, id: string): Promise<void>
    /** Only the user's own; the latest `MAX_PUSH_DEVICES` gone ones are kept. */
    markGone(userId: string, id: string, at: Date): Promise<void>
    /** The latest first. */
    listGoneByUser(userId: string): Promise<PushDevice[]>
    /**
     * Both lists as of one moment. Read apart, a browser that becomes gone in
     * between would be in neither, as if its reader had removed it.
     */
    listWithGone(
        userId: string,
    ): Promise<{ devices: PushDevice[]; gone: PushDevice[] }>
    /** The browser signed out. */
    deleteByEndpoint(endpoint: string): Promise<void>
}
