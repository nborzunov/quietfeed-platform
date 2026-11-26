/*
 * Minimal server-sent events reader over fetch for API tests: collects frames
 * and notices when the server ends the stream.
 */

export type Frame = { id?: string; event: string; data: unknown }

export class StreamClient {
    frames: Frame[] = []
    ended = false
    status = 0
    headers = new Headers()
    #controller = new AbortController()

    static async open(
        base: string,
        init: {
            token?: string
            /** Full Cookie header; overrides `token`. */
            cookie?: string
            lastEventId?: string
            query?: string
        } = {},
    ) {
        const client = new StreamClient()
        const headers: Record<string, string> = {
            origin: "http://localhost:5173",
        }
        if (init.token) headers.cookie = `session=${init.token}`
        if (init.cookie) headers.cookie = init.cookie
        if (init.lastEventId) headers["last-event-id"] = init.lastEventId
        const response = await fetch(`${base}/events${init.query ?? ""}`, {
            headers,
            signal: client.#controller.signal,
        })
        client.status = response.status
        client.headers = response.headers
        if (response.status !== 200) {
            client.ended = true
            await response.body?.cancel()
            return client
        }
        void client.#read(response.body!)
        return client
    }

    async #read(body: ReadableStream<Uint8Array>) {
        const decoder = new TextDecoder()
        let buffer = ""
        try {
            for await (const chunk of body) {
                buffer += decoder.decode(chunk, { stream: true })
                let end: number
                while ((end = buffer.indexOf("\n\n")) >= 0) {
                    const block = buffer.slice(0, end)
                    buffer = buffer.slice(end + 2)
                    const frame: Partial<Frame> = {}
                    for (const line of block.split("\n")) {
                        const [field, ...rest] = line.split(": ")
                        const value = rest.join(": ")
                        if (field === "id") frame.id = value
                        if (field === "event") frame.event = value
                        if (field === "data") frame.data = JSON.parse(value)
                    }
                    if (frame.event) this.frames.push(frame as Frame)
                }
            }
        } catch {
            // Aborted by the test.
        }
        this.ended = true
    }

    events(name?: string) {
        return this.frames.filter((frame) =>
            name
                ? frame.event === name
                : !["ready", "heartbeat"].includes(frame.event),
        )
    }

    close() {
        this.#controller.abort()
    }
}
