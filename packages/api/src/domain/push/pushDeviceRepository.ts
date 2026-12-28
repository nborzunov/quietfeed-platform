import type { PushDevice } from "./pushDevice.js"

export interface PushDeviceRepository {
    /**
     * Stores the browser. One already known by its endpoint keeps its id and
     * takes the new account, keys, names and time. Throws `MissingUser` for an
     * erased account.
     */
    save(device: PushDevice): Promise<PushDevice>
    find(id: string): Promise<PushDevice | null>
    /** Newest first. */
    listByUser(userId: string): Promise<PushDevice[]>
    /** Every browser of these users, in no order. */
    listByUsers(userIds: string[]): Promise<PushDevice[]>
    /** Only the user's own; removing one that is gone does nothing. */
    delete(userId: string, id: string): Promise<void>
    /** The browser signed out, or its push service says it is gone. */
    deleteByEndpoint(endpoint: string): Promise<void>
}
