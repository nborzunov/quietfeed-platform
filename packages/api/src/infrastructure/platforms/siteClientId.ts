import { sharedAnswer, UnreadableAnswer } from "./readAnswer.js"

/**
 * The public client id a platform's own site asks its API with, found on a
 * page of the site and kept until the API refuses it.
 */
export class SiteClientId {
    #found?: Promise<string>

    constructor(
        /** Reads the id from a page of the site. */
        private readonly find: () => Promise<unknown>,
        /** Whether the API's failure may mean the id was retired. */
        private readonly refused: (error: unknown) => boolean,
    ) {}

    /** One read with the id; a retired id is replaced once. */
    async use<T>(read: (clientId: string) => Promise<T>): Promise<T> {
        const asked = this.current()
        const clientId = await asked
        try {
            return await read(clientId)
        } catch (error) {
            if (!this.refused(error)) throw error
            // Another read may have replaced it already.
            if (this.#found === asked) this.#found = undefined
            return read(await this.current())
        }
    }

    /** Every Source needs the page, so its failure is no Source's. */
    current(): Promise<string> {
        if (this.#found) return this.#found
        const found = sharedAnswer(this.#read())
        this.#found = found
        found.catch(() => {
            if (this.#found === found) this.#found = undefined
        })
        return found
    }

    async #read(): Promise<string> {
        const id = await this.find()
        if (typeof id !== "string" || !id) throw new UnreadableAnswer()
        return id
    }
}
