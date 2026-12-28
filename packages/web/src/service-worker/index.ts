/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/*
 * Shows push notifications and opens what they are about. It handles no
 * requests and caches nothing; it is registered only when the reader turns
 * Push on in this browser (`lib/push/browser.ts`).
 */
import { self } from '$app/service-worker'
import {
	ANSWER_MS,
	openMessage,
	openNotice,
	readNotice,
	type AppWindow,
	type PushNotice,
} from '../lib/push/worker.ts'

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
		show: (href) => ask(client, href),
	}))
}

function ask(client: WindowClient, href: string): Promise<boolean> {
	const { port1, port2 } = new MessageChannel()
	return new Promise((resolve) => {
		port1.onmessage = () => resolve(true)
		setTimeout(() => resolve(false), ANSWER_MS)
		client.postMessage(openMessage(href), [port2])
	})
}

type SubscriptionChange = ExtendableEvent & {
	oldSubscription?: PushSubscription | null
}

/** The browser replaced its subscription: the account follows the new address. */
self.addEventListener('pushsubscriptionchange', (event) => {
	const change = event as SubscriptionChange
	change.waitUntil(followSubscription(change.oldSubscription?.endpoint))
})

async function followSubscription(oldEndpoint: string | undefined) {
	const answer = await fetch(`${API}/push/devices`, { credentials: 'include' })
	if (!answer.ok) return
	const { publicKey, devices } = (await answer.json()) as {
		publicKey: string | null
		devices: { deviceId: string; endpoint: string }[]
	}
	const old = devices.find(({ endpoint }) => endpoint === oldEndpoint)
	// Not this account's browser (any more): nothing to follow.
	if (!publicKey || !old) return
	const { pushManager } = self.registration
	const next =
		(await pushManager.getSubscription()) ??
		(await pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: publicKey,
		}))
	const { endpoint, keys } = next.toJSON()
	const saved = await fetch(`${API}/push/devices`, {
		method: 'PUT',
		credentials: 'include',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ endpoint, keys }),
	})
	if (saved.ok && endpoint !== old.endpoint)
		await fetch(`${API}/push/devices/${encodeURIComponent(old.deviceId)}`, {
			method: 'DELETE',
			credentials: 'include',
		})
}
