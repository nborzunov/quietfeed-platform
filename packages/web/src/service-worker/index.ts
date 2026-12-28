/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/*
 * Shows push notifications and opens what they are about. It handles no
 * requests and caches no pages; it is registered only when the reader turns
 * Push on in this browser (`lib/push/browser.ts`).
 */
import { self } from '$app/service-worker'
import {
	answerMs,
	followAddress,
	HELLO,
	listeningLock,
	openMessage,
	openNotice,
	PUSH_LOCK,
	readNotice,
	type AppWindow,
	type PushNotice,
} from '../lib/push/worker.ts'
import { pushMemory } from '../lib/push/memory.ts'
import { fetchWithin, REQUEST_MS } from '../lib/push/time.ts'

const API = '/api'

// A new version has no old pages to stay compatible with.
self.addEventListener('install', () => void self.skipWaiting())
self.addEventListener('activate', (event) =>
	event.waitUntil(self.clients.claim()),
)

self.addEventListener('push', (event) => {
	const notice = readNotice(event.data?.text())
	if (!notice) return
	event.waitUntil(
		self.registration.showNotification(notice.title, {
			body: notice.body,
			icon: '/icons/icon-192.png',
			// A repeated delivery replaces the first instead of showing twice.
			tag: notice.notificationId,
			data: notice,
		}),
	)
})

self.addEventListener('notificationclick', (event) => {
	event.notification.close()
	const { url, notificationId } = event.notification.data as PushNotice
	event.waitUntil(
		Promise.all([
			openNotice(url, {
				windows,
				open: (href) => self.clients.openWindow(href),
			}),
			markRead(notificationId),
		]),
	)
})

/** Failing is fine: the notification stays unread in the app. */
const markRead = (notificationId: string) =>
	fetch(`${API}/notifications/${encodeURIComponent(notificationId)}/read`, {
		method: 'POST',
		credentials: 'include',
		keepalive: true,
	}).catch(() => {})

async function windows(): Promise<AppWindow[]> {
	const clients = await self.clients.matchAll({
		type: 'window',
		includeUncontrolled: true,
	})
	return clients.map((client) => ({
		focused: client.focused,
		visible: client.visibilityState === 'visible',
		focus: () => client.focus(),
		// A tab without a listening app (still loading, or just an image) is sent
		// there instead. After `focus` a click may no longer open a window.
		show: async (href) =>
			(await ask(client, href)) || (await client.navigate(href)) !== null,
	}))
}

self.addEventListener('message', ({ data, source, ports }) => {
	if (data === HELLO && source instanceof WindowClient)
		ports[0]?.postMessage(source.id)
})

/** Whether the app runs in this tab and listens to the worker. */
async function appRuns({ id }: WindowClient) {
	const { held } = await self.navigator.locks.query()
	return (held ?? []).some(({ name }) => name === listeningLock(id))
}

async function ask(client: WindowClient, href: string): Promise<boolean> {
	const waitMs = answerMs(await appRuns(client).catch(() => false))
	const { port1, port2 } = new MessageChannel()
	return new Promise((resolve) => {
		port1.onmessage = () => resolve(true)
		setTimeout(() => resolve(false), waitMs)
		client.postMessage(openMessage(href), [port2])
	})
}

type SubscriptionChange = ExtendableEvent & {
	oldSubscription?: PushSubscription | null
}

/** The browser replaced its subscription. */
self.addEventListener('pushsubscriptionchange', (event) => {
	const change = event as SubscriptionChange
	change.waitUntil(
		self.navigator.locks.request(PUSH_LOCK, () =>
			followAddress(change.oldSubscription?.endpoint, account),
		),
	)
})

const memory = pushMemory(self.caches)

const devices = (path = '', init?: RequestInit) =>
	fetchWithin(REQUEST_MS)(`${API}/push/devices${path}`, {
		credentials: 'include',
		...init,
	})

/** The signed-in account's push registration, for `followAddress`. */
const account: Parameters<typeof followAddress>[1] = {
	remembered: async () => (await memory.read()).remembered?.endpoint,
	async list() {
		const answer = await devices()
		return answer.ok ? answer.json() : { publicKey: null, devices: [] }
	},
	async subscribe(publicKey) {
		const { pushManager } = self.registration
		const subscription =
			(await pushManager.getSubscription()) ??
			(await pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: publicKey,
			}))
		return {
			endpoint: subscription.endpoint,
			keys: subscription.toJSON().keys,
		}
	},
	register: async (address) =>
		(
			await devices('', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(address),
			})
		).ok,
	async remove(deviceId) {
		await devices(`/${encodeURIComponent(deviceId)}`, { method: 'DELETE' })
	},
	async remember(endpoint) {
		const { remembered: before } = await memory.read()
		if (before) await memory.write({ ...before, endpoint })
	},
}
