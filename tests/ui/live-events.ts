import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import {
	READY_FRAME,
	type ReadyMessage,
} from '../../packages/api/src/api/eventsProtocol.ts'
import {
	eventAudience,
	eventPayloadSchemas,
	type EventPayloadName,
	type EventPayloads,
} from '../../packages/api/src/domain/events/payloads.ts'
import { unknownFields } from '../stand-in/contracts.ts'
import type { StandInServer } from '../stand-in/server.ts'

/*
 * A connected `/events` stream for a spec that opts in; without it the fixture
 * refuses the stream and the reader polls. `page.route` can only answer with a
 * whole body, so the request goes on to a small local server that keeps it open.
 * The page's own `EventSource` then reads real frames, which a replacement
 * injected into the page would not prove.
 */

const HEARTBEAT_MS = 25_000

/**
 * Connects the page's live stream to the fixture's API. Call it after
 * `readerFixture` and before opening the page. Everything the API would publish
 * for this reader arrives by itself; `push` sends an event of the spec's own.
 */
export async function connectLiveEvents(
	page: Page,
	{ server }: { server: StandInServer },
) {
	const streams = new Set<ServerResponse>()
	let connections = 0
	let sent = 0
	const frame = (name: string, data: unknown, id = '') =>
		`${id && `id: ${id}\n`}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

	const http = createServer((request, response) => {
		const { searchParams } = new URL(request.url!, 'http://localhost')
		const ready: ReadyMessage = {
			resync: searchParams.has('lastEventId'),
			heartbeatMs: HEARTBEAT_MS,
		}
		response.writeHead(200, {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-store, no-transform',
		})
		response.write(`retry: 2000\n${frame(READY_FRAME, ready)}`)
		connections += 1
		streams.add(response)
		response.on('close', () => streams.delete(response))
	})
	await new Promise<void>((done) => http.listen(0, '127.0.0.1', done))
	const { port } = http.address() as AddressInfo
	await page.route(
		(url) => url.pathname === '/api/events',
		(route) =>
			route.continue({
				url: `http://127.0.0.1:${port}/events${new URL(route.request().url()).search}`,
			}),
	)

	/** Sends the event to the page, as the API's stream frames it. */
	function push<N extends EventPayloadName>(
		name: N,
		payload: EventPayloads[N],
	) {
		const unknown = unknownFields(
			payload,
			eventPayloadSchemas[name].parse(payload),
		)
		if (unknown.length > 0)
			throw new Error(`${name} has no ${unknown.join(', ')}`)
		if (streams.size === 0) throw new Error('The page has no live stream open')
		sent += 1
		for (const stream of streams)
			stream.write(frame(name, payload, `fixture-${sent}`))
	}
	const stop = server.onEvent(({ name, payload }) => {
		const audience = eventAudience(name, payload)
		const forReader =
			'userId' in audience
				? audience.userId === server.user.id
				: server.follows(audience.rssLink)
		if (forReader && streams.size > 0) push(name, payload)
	})
	page.once('close', () => {
		stop()
		http.close()
		http.closeAllConnections()
	})
	return {
		push,
		/** How often the page has opened the stream. */
		connections: () => connections,
	}
}
