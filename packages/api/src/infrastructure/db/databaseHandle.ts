import { AsyncLocalStorage } from "node:async_hooks"
import type { Database } from "./database.js"

export class DatabaseHandle {
    private readonly storage = new AsyncLocalStorage<Database>()

    constructor(private readonly root: Database) {}

    get current(): Database {
        return this.storage.getStore() ?? this.root
    }

    transaction<T>(work: () => Promise<T>): Promise<T> {
        return this.root.transaction((tx) => {
            return this.storage.run(tx as unknown as Database, work)
        })
    }
}
