import { test as base, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { eventually, Stack, unavailableReason } from './stack'

export { expect, eventually }

export type Reader = { id: string; email: string }

type WorkerFixtures = { stack: Stack }

/** One real stack per worker (the suite runs with one worker). */
export const test = base.extend<{ baseURL: string }, WorkerFixtures>({
	stack: [
		async ({}, use) => {
			const reason = await unavailableReason()
			if (reason) {
				// A skipped run would pass in CI without having run anything.
				if (process.env.CI) throw new Error(reason)
				base.skip(true, reason)
				return
			}
			const stack = new Stack()
			try {
				await stack.start()
				await use(stack)
			} finally {
				await stack.close()
			}
		},
		{ scope: 'worker', timeout: 300_000 },
	],
	baseURL: async ({ stack }, use) => use(stack.webOrigin),
})

/** Signs a new reader in through the real API; the cookie lands in the page's context. */
export async function signIn(page: Page, stack: Stack): Promise<Reader> {
	const email = `reader-${randomUUID().slice(0, 8)}@example.com`
	const request = await page.request.post('/api/auth/sign-in/request', {
		data: { email },
	})
	expect(request.ok()).toBe(true)
	const code = await eventually(() => {
		const found = stack.signInCode(email)
		if (!found) throw new Error('no sign-in code yet')
		return found
	})
	const verified = await page.request.post('/api/auth/sign-in/verify', {
		data: { email, code },
	})
	expect(verified.ok()).toBe(true)
	const { id } = (await verified.json()) as { id: string }
	return { id, email }
}

export async function api<T = unknown>(
	page: Page,
	method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
	path: string,
	data?: unknown,
): Promise<T> {
	const response = await page.request.fetch(`/api${path}`, { method, data })
	const body = await response.json().catch(() => null)
	if (!response.ok())
		throw new Error(
			`${method} ${path} → ${response.status()} ${JSON.stringify(body)}`,
		)
	return body as T
}

/** Subscribes the reader to a fixture feed; returns the Source's rssLink. */
export async function subscribe(page: Page, reader: Reader, feedUrl: string) {
	await api(page, 'POST', '/feed/preview', {
		userId: reader.id,
		rawRssLink: feedUrl,
	})
	const { rssLink } = await api<{ rssLink: string }>(page, 'POST', '/feed', {
		userId: reader.id,
		rawRssLink: feedUrl,
	})
	return rssLink
}

export function sourceUrl(rssLink: string) {
	return `/?source=${encodeURIComponent(rssLink)}`
}

/** Notifications stored for the reader, by type. */
export async function notificationRows(stack: Stack, reader: Reader) {
	return stack.sql<{ type: string; read_at: Date | null; id: string }>(
		'SELECT id, type, read_at FROM notifications WHERE user_id = $1 ORDER BY created_at',
		[reader.id],
	)
}
