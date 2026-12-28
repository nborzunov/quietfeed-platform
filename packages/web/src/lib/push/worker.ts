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

/** How long a focused tab may take to say it shows the target. */
export const ANSWER_MS = 1500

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
	/** Asks the page to go there; false when it doesn't answer in time. */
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
