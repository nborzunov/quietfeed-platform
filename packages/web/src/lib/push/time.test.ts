import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { fetchWithin } from './time.ts'

test('a request that gets no answer in time is stopped, not left running', async (t) => {
	const closed = new Promise<void>((resolve) => {
		const server = createServer((request) => request.on('close', resolve))
		t.after(() => server.close())
		server.listen(0, async () => {
			const { port } = server.address() as AddressInfo
			await assert.rejects(fetchWithin(20)(`http://127.0.0.1:${port}/`), {
				name: 'TimeoutError',
			})
		})
	})
	await closed
})
