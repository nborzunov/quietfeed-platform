import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { setTimeout as sleep } from "node:timers/promises"
import { ElasticsearchClient } from "../../infrastructure/search/elasticsearchClient.js"
import { ElasticsearchPostIndex } from "../../infrastructure/search/elasticsearchPostIndex.js"
import { docker, skipWithoutDocker } from "./dockerContainer.js"

/*
 * Elasticsearch for the search tests. It takes most of a minute to start, so
 * one container serves a whole test run: `testServers.ts` names it and removes
 * it, and the first test file that needs it starts it. A file run on its own
 * starts and removes one itself. TEST_ELASTICSEARCH_URL uses a node that runs
 * already; it must be one for tests only, because `app.test.ts` rebuilds the
 * index the app itself uses. Every other file has indexes of its own.
 */

const IMAGE = "docker.elastic.co/elasticsearch/elasticsearch:9.2.3"

/** `skip` value for node:test. */
export function skipWithoutElasticsearch(): string | false {
    return process.env.TEST_ELASTICSEARCH_URL ? false : skipWithoutDocker()
}

async function startContainer(): Promise<{ url: string; remove(): void }> {
    const running = process.env.TEST_ELASTICSEARCH_URL
    if (running) return { url: running, remove() {} }
    const shared = process.env.TEST_ELASTICSEARCH_CONTAINER
    const name = shared ?? `rf-test-elasticsearch-${randomUUID().slice(0, 8)}`
    const run = docker(
        [
            "run",
            "-d",
            "--name",
            name,
            "-p",
            "127.0.0.1::9200",
            ...[
                "discovery.type=single-node",
                "xpack.security.enabled=false",
                "xpack.ml.enabled=false",
                // A developer's nearly full disk is no reason to refuse writes.
                "cluster.routing.allocation.disk.threshold_enabled=false",
                "ES_JAVA_OPTS=-Xms512m -Xmx512m",
            ].flatMap((entry) => ["-e", entry]),
            IMAGE,
        ],
        300_000,
    )
    // Another file of this run may have started it already.
    if (run.status !== 0 && !/is already in use by container/.test(run.stderr))
        throw new Error(`Could not start Elasticsearch: ${run.stderr}`)
    const remove = () => {
        if (!shared) docker(["rm", "-f", "-v", name])
    }
    for (let attempt = 0; ; attempt += 1) {
        const address = docker(["port", name, "9200"]).stdout.trim()
        const url = `http://${address.split("\n")[0]}`
        const ready = address
            ? await fetch(url).then(
                  (response) => response.ok,
                  () => false,
              )
            : false
        if (ready) return { url, remove }
        if (attempt > 300) {
            const { stdout } = docker(["logs", "--tail", "20", name])
            remove()
            throw new Error(`Elasticsearch did not become ready: ${stdout}`)
        }
        await sleep(500)
    }
}

export type TestPostIndex = Awaited<ReturnType<typeof startTestPostIndex>>

/** This file's own search index, behind a switch that cuts it off. */
export async function startTestPostIndex() {
    const container = await startContainer()
    let down = false
    let beforeRequest: ((path: string) => Promise<void>) | undefined
    const proxy = createServer(async (request, response) => {
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(chunk as Buffer)
        await beforeRequest?.(request.url!)
        if (down) return void request.socket.destroy()
        const answer = await fetch(`${container.url}${request.url}`, {
            method: request.method,
            headers: request.headers["content-type"]
                ? { "content-type": request.headers["content-type"] }
                : {},
            body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
        })
        response.writeHead(answer.status, {
            "content-type": "application/json",
        })
        response.end(Buffer.from(await answer.arrayBuffer()))
    })
    await new Promise<void>((resolve) =>
        proxy.listen(0, "127.0.0.1", () => resolve()),
    )
    const { port } = proxy.address() as AddressInfo
    const index = new ElasticsearchPostIndex(
        new ElasticsearchClient({ url: `http://127.0.0.1:${port}` }),
        `test-${randomUUID().slice(0, 8)}`,
    )
    return {
        index,
        /** Where the node answers, for a test that starts the app. */
        url: `http://127.0.0.1:${port}`,
        /** Elasticsearch stops answering, as in an outage. */
        stop() {
            down = true
        },
        start() {
            down = false
        },
        /** Runs `work` before each request reaches Elasticsearch, until replaced. */
        beforeRequest(work: ((path: string) => Promise<void>) | undefined) {
            beforeRequest = work
        },
        /** An empty live index, reachable, with nothing waiting to run. */
        async reset() {
            down = false
            beforeRequest = undefined
            await index.drop()
            await index.startBuilding()
            await index.finishBuilding()
        },
        async close() {
            down = false
            beforeRequest = undefined
            await index.drop()
            proxy.closeAllConnections()
            proxy.close()
            container.remove()
        },
    }
}
