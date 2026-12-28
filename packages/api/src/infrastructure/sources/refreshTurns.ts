import {
    RefreshesBusy,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import { refreshConnections } from "../db/poolConfig.js"

/**
 * How long a refresh waits for its turn: as long as a slow site may take to
 * answer, so turns come free in that time, and short enough for a reader.
 */
export const REFRESH_TURN_WAIT_MS = 15_000

type Side = "readers" | "automatic"

/**
 * Limits how many refreshes run at once in this process, within
 * `refreshConnections`. Waiting for a turn takes no database connection.
 */
export class RefreshTurns {
    readonly #running = { readers: 0, automatic: 0 }
    readonly #waiting: Record<Side, (() => void)[]> = {
        readers: [],
        automatic: [],
    }

    async run<T>(mode: RefreshMode, work: () => Promise<T>): Promise<T> {
        const side = mode === "automatic" ? "automatic" : "readers"
        await this.#turn(side)
        try {
            return await work()
        } finally {
            this.#running[side] -= 1
            this.#startWaiting()
        }
    }

    #turn(side: Side): Promise<void> {
        return new Promise((resolve, reject) => {
            const line = this.#waiting[side]
            const start = () => {
                clearTimeout(timer)
                resolve()
            }
            const timer = setTimeout(() => {
                line.splice(line.indexOf(start), 1)
                reject(new RefreshesBusy())
            }, REFRESH_TURN_WAIT_MS)
            line.push(start)
            this.#startWaiting()
        })
    }

    /** Readers go first; within a side, whoever waited longest. */
    #startWaiting() {
        for (const side of ["readers", "automatic"] as const)
            while (this.#waiting[side].length > 0 && this.#hasRoom(side)) {
                this.#running[side] += 1
                this.#waiting[side].shift()!()
            }
    }

    #hasRoom(side: Side): boolean {
        const { readers, automatic } = this.#running
        return (
            readers + automatic < refreshConnections.total &&
            this.#running[side] < refreshConnections[side]
        )
    }
}
