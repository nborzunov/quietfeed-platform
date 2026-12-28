/**
 * What the service worker does with a push and a click on it, without the
 * worker's own globals. Imported by the worker and by the page it messages, so
 * it imports nothing itself.
 */

/** A push message, as the API writes it (`infrastructure/push/webPushSender.ts`). */
export type PushNotice = {
	title: string
	body: string
	/** A path in the app. */
	url: string
	notificationId: string
}

/**
 * How long a focused tab may take to say it shows the target; then it is loaded
 * again. Long while the app runs in it, because that would stop what it plays.
 * Short otherwise: the app is still loading there, or it shows just an image.
 */
export const answerMs = (appRuns: boolean) => (appRuns ? 5000 : 500)

/** The page and the worker change the subscription one at a time. */
export const PUSH_LOCK = 'media-crawler-push'

/**
 * A tab holds this lock while it listens to the worker, which can see so also
 * after it was stopped and started. Only the worker knows a tab's client id, so
 * the tab asks for it first (`HELLO`).
 */
export const listeningLock = (clientId: string) =>
	`media-crawler-push-listening:${clientId}`
export const HELLO = 'push.hello'

const OPEN = 'push.open'

/** A path in this app; anything that leads elsewhere becomes the home page. */
function appPath(url: string): string {
	const home = 'https://app.invalid'
	try {
		const { origin, pathname, search, hash } = new URL(url, home)
		return origin === home ? pathname + search + hash : '/'
	} catch {
		return '/'
	}
}

export function readNotice(text: string | undefined): PushNotice | null {
	try {
		const { title, body, url, notificationId } = JSON.parse(text ?? '')
		if (
			![title, body, url, notificationId].every(
				(value) => typeof value === 'string',
			)
		)
			return null
		return { title, body, url: appPath(url), notificationId }
	} catch {
		return null
	}
}

/** One open tab of the app. */
export type AppWindow = {
	focused: boolean
	visible: boolean
	focus(): Promise<unknown>
	/** Brings the tab to `href`; false when that isn't possible. */
	show(href: string): Promise<boolean>
}

/** Shows `href` in the tab in use, else in any tab, else in a new one. */
export async function openNotice(
	href: string,
	env: {
		windows(): Promise<AppWindow[]>
		open(href: string): Promise<unknown>
	},
) {
	const tabs = await env.windows()
	const tab =
		tabs.find(({ focused }) => focused) ??
		tabs.find(({ visible }) => visible) ??
		tabs[0]
	try {
		if (tab) {
			await tab.focus()
			if (await tab.show(href)) return
		}
	} catch {
		/* The tab closed meanwhile, or the browser refused to focus it. */
	}
	await env.open(href)
}

export const openMessage = (href: string) => ({ type: OPEN, href })

/** Where the worker asks the page to go; null for any other message. */
export function openedHref(message: unknown): string | null {
	if (typeof message !== 'object' || message === null) return null
	const { type, href } = message as { type?: unknown; href?: unknown }
	return type === OPEN && typeof href === 'string' ? appPath(href) : null
}

type Address = { endpoint: string; keys: unknown }

/**
 * The browser replaced its subscription: the account follows the new address.
 * If saving it fails, the next app start registers it (`settlePush`).
 */
export async function followAddress(
	/** Missing in browsers that don't say which subscription ended. */
	ended: string | undefined,
	env: {
		remembered(): Promise<string | undefined>
		list(): Promise<{
			publicKey: string | null
			devices: { deviceId: string; endpoint: string }[]
			gone?: { deviceId: string; endpoint: string }[]
		}>
		subscribe(publicKey: string): Promise<Address>
		/** Whether the API saved it. */
		register(address: Address): Promise<boolean>
		remove(deviceId: string): Promise<void>
		remember(endpoint: string): Promise<void>
	},
) {
	const old = ended ?? (await env.remembered())
	const { publicKey, devices, gone = [] } = await env.list()
	const device = [...devices, ...gone].find(({ endpoint }) => endpoint === old)
	// Not this account's browser (any more): nothing to follow.
	if (!publicKey || !device) return
	const next = await env.subscribe(publicKey)
	if (!(await env.register(next))) return
	await env.remember(next.endpoint)
	if (next.endpoint !== device.endpoint) await env.remove(device.deviceId)
}
