import type { Page, Worker } from '@playwright/test'
import { expect, test } from './test'
import {
	apiRoutePath,
	isFixtureApiUrl,
	readerFixture,
	source,
} from './fixtures'
import { m } from '../copy'

/*
 * The real service worker, given a push through the browser's own debugging
 * protocol. The default headless shell can't show notifications; full Chromium can.
 */
test.use({ channel: 'chromium' })

test('a push shows a notification; a click goes to its Post in the open tab and marks it read', async ({
	page,
	context,
}) => {
	const { server } = await readerFixture(page)
	await context.grantPermissions(['notifications'])
	const readByWorker: string[] = []
	// Requests of the service worker itself reach the context, not the page.
	await context.route(
		(url) => isFixtureApiUrl(url),
		(route) => {
			if (!route.request().serviceWorker()) return route.fallback()
			const url = new URL(route.request().url())
			const path = apiRoutePath(url)
			readByWorker.push(`${route.request().method()} ${path}`)
			return route.fulfill({
				json: {
					ok: true,
					notificationId: 'n1',
					readAt: '2026-11-19T09:00:00Z',
					unreadCount: 0,
				},
			})
		},
	)
	await page.goto('/notifications')
	// A tab that is still loading can't answer the worker.
	await expect(
		page.getByRole('heading', { level: 1, name: m.notifyFeed.title }),
	).toBeVisible()
	expect(server.signedIn).toBe(true)
	const worker = await startWorker(page)
	await deliver(page, {
		title: 'Increment',
		body: 'The quiet craft of maintaining software',
		url: `/?source=${encodeURIComponent(source)}&post=craft`,
		notificationId: 'n1',
	})
	const shown = () =>
		worker.evaluate(async () => {
			const scope = self as unknown as ServiceWorkerGlobalScope
			const list = await scope.registration.getNotifications()
			return list.map(({ title, body, tag }) => ({ title, body, tag }))
		})
	await expect.poll(shown).toEqual([
		{
			title: 'Increment',
			body: 'The quiet craft of maintaining software',
			tag: 'n1',
		},
	])
	await click(worker)
	await expect(page).toHaveURL(/post=craft/)
	await expect(
		page.getByRole('heading', {
			name: 'The quiet craft of maintaining software',
		}),
	).toBeVisible()
	await expect.poll(() => readByWorker).toEqual(['POST /notifications/n1/read'])
	expect(await shown()).toEqual([])
	expect(context.pages()).toHaveLength(1)
})

test('a click also reaches a window that can’t answer the worker', async ({
	page,
	context,
}) => {
	await readerFixture(page)
	await context.grantPermissions(['notifications'])
	await page.goto('/notifications')
	const worker = await startWorker(page)
	// The site's own image, opened by itself: no app runs in it.
	await page.goto('/icons/icon-192.png')
	await deliver(page, {
		title: 'Increment',
		body: '',
		url: '/settings?tab=notifications',
		notificationId: 'n1',
	})
	await expect
		.poll(() =>
			worker.evaluate(async () => {
				const scope = self as unknown as ServiceWorkerGlobalScope
				return (await scope.registration.getNotifications()).length
			}),
		)
		.toBe(1)
	await click(worker)
	await expect(page).toHaveURL(/\/settings\?tab=notifications/)
	expect(context.pages()).toHaveLength(1)
})

type ServiceWorkerGlobalScope = {
	registration: ServiceWorkerRegistration
	dispatchEvent(event: Event): boolean
}

async function startWorker(page: Page): Promise<Worker> {
	const started = page.context().waitForEvent('serviceworker')
	await page.evaluate(async () => {
		await navigator.serviceWorker.register('/service-worker.js', {
			type: 'module',
		})
		await navigator.serviceWorker.ready
	})
	return started
}

/** A push from the browser's push service, already decrypted. */
async function deliver(page: Page, message: object) {
	const cdp = await page.context().newCDPSession(page)
	const registration = new Promise<string>((resolve) =>
		cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
			if (registrations[0]) resolve(registrations[0].registrationId)
		}),
	)
	await cdp.send('ServiceWorker.enable')
	await cdp.send('ServiceWorker.deliverPushMessage', {
		origin: new URL(page.url()).origin,
		registrationId: await registration,
		data: JSON.stringify(message),
	})
}

/**
 * A click on the shown notification. Only a real one may focus a tab, so
 * `focus` is stood in for here.
 */
const click = (worker: Worker) =>
	worker.evaluate(async () => {
		const scope = self as unknown as ServiceWorkerGlobalScope & {
			WindowClient: { prototype: { focus(): Promise<unknown> } }
			NotificationEvent: new (
				type: string,
				init: { notification: Notification },
			) => Event
		}
		scope.WindowClient.prototype.focus = async function () {
			return this
		}
		const [notification] = await scope.registration.getNotifications()
		const event = new scope.NotificationEvent('notificationclick', {
			notification: notification!,
		})
		Object.defineProperty(event, 'waitUntil', { value: () => {} })
		scope.dispatchEvent(event)
	})
