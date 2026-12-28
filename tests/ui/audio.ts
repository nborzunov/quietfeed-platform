import type { Page } from '@playwright/test'

/** A silent WAV file of so many seconds. */
function silence(seconds: number): Buffer {
	const rate = 8000
	const header = Buffer.alloc(44)
	header.write('RIFF', 0)
	header.writeUInt32LE(36 + seconds * rate, 4)
	header.write('WAVEfmt ', 8)
	header.writeUInt32LE(16, 16)
	header.writeUInt16LE(1, 20)
	header.writeUInt16LE(1, 22)
	header.writeUInt32LE(rate, 24)
	header.writeUInt32LE(rate, 28)
	header.writeUInt16LE(1, 32)
	header.writeUInt16LE(8, 34)
	header.write('data', 36)
	header.writeUInt32LE(seconds * rate, 40)
	return Buffer.concat([header, Buffer.alloc(seconds * rate, 128)])
}

/** Serves an episode's file at `url` in parts, as podcast hosts do; counts the requests. */
export async function serveAudio(page: Page, url: string, seconds: number) {
	const file = silence(seconds)
	const requests: string[] = []
	await page.route(url, (route) => {
		requests.push(route.request().url())
		const range = /bytes=(\d+)-(\d*)/.exec(
			route.request().headers()['range'] ?? '',
		)
		const from = Number(range?.[1] ?? 0)
		const to = range?.[2] ? Number(range[2]) : file.length - 1
		return route.fulfill({
			status: range ? 206 : 200,
			headers: {
				'content-type': 'audio/wav',
				'accept-ranges': 'bytes',
				...(range
					? { 'content-range': `bytes ${from}-${to}/${file.length}` }
					: {}),
			},
			body: file.subarray(from, to + 1),
		})
	})
	return requests
}
