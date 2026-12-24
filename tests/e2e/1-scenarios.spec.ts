import type { Page } from '@playwright/test'
import {
	api,
	eventually,
	expect,
	notificationRows,
	signIn,
	sourceUrl,
	subscribe,
	test,
} from './support/fixtures'
import type { Stack } from './support/stack'
import { ANY, emails, inOrder, m, startsWith } from '../copy'

/*
 * Browser scenarios against the real stack: two API instances behind a proxy,
 * one Redis, a disposable PostgreSQL database, fixture feeds and a mail sink.
 * Each scenario uses its own reader and feed, so the shared stack carries no
 * state between them.
 */

const bell = (page: Page) => page.locator('[data-feed-bell]')

async function shot(page: Page, name: string) {
	await page.screenshot({ path: test.info().outputPath(`${name}.png`) })
}

async function emailsFor(stack: Stack, address: string, count: number) {
	return eventually(() => {
		const mails = stack.emailsTo(address)
		if (mails.length < count)
			throw new Error(`${mails.length} of ${count} emails`)
		return mails
	})
}

async function notify(page: Page, rssLink: string, email = true) {
	await api(page, 'PATCH', '/settings/subscriptions/notify', {
		rssLink,
		notify: true,
		email,
	})
}

test('Notify → crawl → notification, email, live counts and a new-Posts bar → opening the Post reads it', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const feed = stack.feeds.create('notify', 2)
	const rssLink = await subscribe(page, reader, feed)

	await page.goto(sourceUrl(rssLink))
	await page
		.getByRole('button', { name: startsWith(m.notify.bellOff(ANY)) })
		.click()
	await page
		.getByRole('dialog')
		.getByRole('switch', { name: m.notify.notifyMe })
		.click()
	await expect(
		page.getByRole('button', { name: startsWith(m.notify.bellOn(ANY)) }),
	).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(page.getByText(m.postCount(2), { exact: true })).toBeVisible()

	const [title] = stack.feeds.add('notify', 1)
	await stack.makeDue(rssLink)

	// Live, without reloading: bell, Subscriptions badge, per-Source count, bar.
	await expect(bell(page)).toHaveAttribute('aria-label', m.notifyFeed.bell(1), {
		timeout: 30_000,
	})
	await expect(
		page.getByRole('link', { name: m.unreadCount(m.subscriptions, 1) }),
	).toBeVisible()
	await expect(
		page.getByRole('link', {
			name: inOrder('Fixture notify', m.unreadPosts(1)),
		}),
	).toBeVisible()
	const bar = page.locator('[data-new-posts]')
	await expect(bar).toContainText(m.live.newPosts(1))
	// Not inserted until asked for.
	await expect(page.getByText(m.postCount(2), { exact: true })).toBeVisible()
	await expect(page.getByRole('link', { name: m.openPost(title) })).toHaveCount(
		0,
	)
	await shot(page, 'new-posts-bar')
	await bar.click()
	await expect(
		page.getByRole('link', { name: m.openPost(title) }),
	).toBeVisible()
	await expect(bar).toHaveCount(0)

	const [mail] = await emailsFor(stack, reader.email, 1)
	expect(mail!.subject).toContain(title)
	expect(mail!.headers?.['List-Unsubscribe-Post']).toBe(
		'List-Unsubscribe=One-Click',
	)

	// Opening the Post (from the list, not the notification) reads its notification.
	await page.getByRole('link', { name: m.openPost(title) }).click()
	await expect(page).toHaveURL(/post=/)
	await expect(bell(page)).toHaveAttribute('aria-label', m.notifyFeed.bell(0))

	// Two instances crawled; exactly one notification and one email exist.
	// The bell empties before the server answers, so wait for the stored read.
	const rows = await eventually(async () => {
		const rows = await notificationRows(stack, reader)
		expect(rows[0]?.read_at).toBeTruthy()
		return rows
	})
	expect(rows.map((row) => row.type)).toEqual(['new_post'])
	await page.waitForTimeout(2_000)
	expect(stack.emailsTo(reader.email)).toHaveLength(1)
})

test('Notify turns on from the Source bell, the row menu and Settings → Save without a page error', async ({
	page,
	stack,
}) => {
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	const reader = await signIn(page, stack)
	const bellLink = await subscribe(
		page,
		reader,
		stack.feeds.create('notify-bell', 1),
	)
	const rowLink = await subscribe(
		page,
		reader,
		stack.feeds.create('notify-row', 1),
	)
	const settingsLink = await subscribe(
		page,
		reader,
		stack.feeds.create('notify-settings', 1),
	)
	const notifyOn = async () =>
		(
			await api<{ feeds: { rssLink: string; notify: boolean }[] }>(
				page,
				'GET',
				`/feed?userId=${reader.id}`,
			)
		).feeds
			.filter((feed) => feed.notify)
			.map((feed) => feed.rssLink)
			.sort()

	await page.goto(sourceUrl(bellLink))
	await page
		.getByRole('button', { name: m.notify.bellOff('Fixture notify-bell') })
		.click()
	await page
		.getByRole('dialog')
		.getByRole('switch', { name: m.notify.notifyMe })
		.click()
	await expect(
		page.getByRole('button', {
			name: m.notify.bellOn('Fixture notify-bell'),
		}),
	).toBeVisible()
	await page.keyboard.press('Escape')

	await page.goto('/')
	await page
		.getByRole('button', {
			name: m.subscriptionActionsFor('Fixture notify-row'),
		})
		.click()
	await page.getByRole('menuitem', { name: m.notify.notificationsMenu }).click()
	const rowSwitch = page
		.getByRole('dialog')
		.getByRole('switch', { name: m.notify.notifyMe })
	await rowSwitch.click()
	await expect(rowSwitch).toHaveAttribute('aria-checked', 'true')
	await page.keyboard.press('Escape')

	await page.goto('/settings')
	await page.getByRole('tab', { name: m.notify.tab }).click()
	await page
		.getByRole('switch', {
			name: m.notify.notifyFor('Fixture notify-settings'),
		})
		.click()
	await page.getByRole('button', { name: m.saveBar.save }).click()
	await expect(page.getByText(m.saveBar.saved)).toBeVisible()

	expect(await notifyOn()).toEqual([bellLink, rowLink, settingsLink].sort())
	await page.goto('/')
	await expect(
		page.getByRole('navigation', { name: m.mainNavigation }),
	).toBeVisible()
	expect(errors).toEqual([])
})

test('a burst of more than three new Posts is one notification and one email; clicking opens the Source filtered to unread', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const rssLink = await subscribe(page, reader, stack.feeds.create('burst', 1))
	await notify(page, rssLink)
	await page.goto('/')
	stack.feeds.add('burst', 4)
	await stack.makeDue(rssLink)
	await expect(bell(page)).toHaveAttribute('aria-label', m.notifyFeed.bell(1), {
		timeout: 30_000,
	})
	await expect(
		page.getByRole('link', { name: m.unreadCount(m.subscriptions, 4) }),
	).toBeVisible()
	const [mail] = await emailsFor(stack, reader.email, 1)
	expect(mail!.subject).toMatch(inOrder(m.live.newPosts(4)))

	await bell(page).click()
	const panel = page.getByRole('dialog', { name: m.notifyFeed.title })
	await expect(
		panel.locator('[data-notification="new_posts_burst"]'),
	).toContainText(m.live.newPosts(4))
	await shot(page, 'burst-panel')
	await panel.locator('[data-notification="new_posts_burst"]').click()
	await expect(page).toHaveURL(/unread=1/)
	await expect(bell(page)).toHaveAttribute('aria-label', m.notifyFeed.bell(0))
	expect(
		(await notificationRows(stack, reader)).map((row) => row.type),
	).toEqual(['new_posts_burst'])
	expect(stack.emailsTo(reader.email)).toHaveLength(1)
})

test("read, Favorite and Later sync across tabs, and other readers' refreshes show live", async ({
	page,
	stack,
	browser,
}) => {
	const reader = await signIn(page, stack)
	const feed = stack.feeds.create('sync', 2)
	const rssLink = await subscribe(page, reader, feed)
	const [unreadTitle] = stack.feeds.add('sync', 1)
	await stack.makeDue(rssLink)
	await eventually(async () => {
		const total = await api<{ unreadTotal: number }>(
			page,
			'GET',
			`/feed/unread-total?userId=${reader.id}`,
		)
		expect(total.unreadTotal).toBe(1)
	})

	// Tab B shows the list; tab A reads and favorites the Post.
	const other = await page.context().newPage()
	await other.goto(sourceUrl(rssLink))
	const row = other.getByRole('link', { name: m.openPost(unreadTitle) })
	await expect(row).toHaveAccessibleDescription(inOrder(`${m.unread}.`))
	await page.goto(sourceUrl(rssLink))
	await page.getByRole('link', { name: m.openPost(unreadTitle) }).click()
	await page.getByRole('button', { name: m.markRead }).click()
	await page.getByRole('button', { name: m.favorite, exact: true }).click()
	await expect(row).toHaveAccessibleDescription(
		inOrder(`${m.read}.`, m.inFavorites),
	)
	await expect(other.getByRole('link', { name: m.subscriptions })).toBeVisible()
	await page.getByRole('button', { name: m.later, exact: true }).click()
	await expect(row).toHaveAccessibleDescription(
		inOrder(`${m.read}.`, m.inFavorites, m.savedForLaterDescription),
	)
	await shot(other, 'synced-tab')
	await other.close()

	// A second reader of the same Source sees the first reader's refresh.
	const second = await browser.newContext({ baseURL: stack.webOrigin })
	const watcher = await second.newPage()
	const reader2 = await signIn(watcher, stack)
	await subscribe(watcher, reader2, feed)
	const live = watcher.waitForResponse(
		(response) => response.url().includes('/api/events') && response.ok(),
	)
	await watcher.goto(sourceUrl(rssLink))
	await live
	await stack.clearCooldown(rssLink)
	stack.feeds.delayMs = 2_500
	try {
		await page.goto(sourceUrl(rssLink))
		const refresh = page.getByRole('button', { name: m.refresh })
		await refresh.click()
		await expect(watcher.locator('[data-refreshing]')).toBeVisible()
		await shot(watcher, 'refreshing-elsewhere')
		await expect(watcher.locator('[data-refreshing]')).toHaveCount(0, {
			timeout: 15_000,
		})
		await expect(
			watcher.getByRole('button', { name: startsWith(m.refreshIn(ANY)) }),
		).toBeVisible()
	} finally {
		stack.feeds.delayMs = 0
		await second.close()
	}
})

test('a Digest on a short schedule → bell and feed → Digest page → history, with its email', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const rssLink = await subscribe(page, reader, stack.feeds.create('digest', 3))
	// Time travel instead of waiting out the schedule and its 2-minute settle delay:
	// the Subscription and its Posts move 10 minutes back, the delivery time 5.
	await stack.sql(
		`UPDATE subscriptions SET subscribed_at = now() - interval '1 hour' WHERE user_id = $1`,
		[reader.id],
	)
	await stack.sql(
		`UPDATE posts SET discovered_at = now() - interval '10 minutes' WHERE rss_link = $1`,
		[rssLink],
	)
	const time = new Date(Date.now() - 5 * 60_000).toISOString().slice(11, 16)
	await api(page, 'PUT', '/settings/timezone', { timezone: 'UTC' })
	await api(page, 'PATCH', '/settings/digest', {
		enabled: true,
		frequency: 'daily',
		time,
		email: true,
	})
	await page.goto('/')
	await expect(bell(page)).toHaveAttribute('aria-label', m.notifyFeed.bell(1), {
		timeout: 90_000,
	})
	await bell(page).click()
	const panel = page.getByRole('dialog', { name: m.notifyFeed.title })
	const item = panel.locator('[data-notification="digest"]')
	await expect(item).toContainText('3')
	await shot(page, 'digest-panel')
	await item.click()
	await expect(page).toHaveURL(/\/digests\/[\w-]+$/)
	// Posts that existed at subscribing start read; a Digest lists read ones too.
	await expect(page.getByText(m.digests.unreadOf(0, 3))).toBeVisible()
	await shot(page, 'digest-page')

	const [mail] = await emailsFor(stack, reader.email, 1)
	expect(mail!.subject).toContain(emails.digest.heading('daily'))

	await page.goto('/digests')
	await expect(
		page.getByRole('heading', { level: 1, name: m.digests.history }),
	).toBeVisible()
	await expect(page.getByRole('main').getByRole('link')).toContainText([
		m.postCount(3),
	])
	const digests = await stack.sql('SELECT id FROM digests WHERE user_id = $1', [
		reader.id,
	])
	expect(digests).toHaveLength(1)
})

test('global Email off masks every Email input and stops emails, keeping in-app notifications', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const rssLink = await subscribe(page, reader, stack.feeds.create('masked', 1))
	await notify(page, rssLink)
	await page.goto('/settings?tab=notifications')
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	await page.getByRole('button', { name: m.saveBar.save }).click()
	await expect(page.getByText(m.saveBar.saved)).toBeVisible()
	const perSource = page.getByRole('switch', {
		name: startsWith(m.notify.emailFor('Fixture masked')),
	})
	await expect(perSource).toBeDisabled()
	await expect(perSource).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: m.notify.turnOnInChannels }).first(),
	).toBeVisible()
	await shot(page, 'email-masked')

	stack.feeds.add('masked', 1)
	await stack.makeDue(rssLink)
	// The notification is created in-app; its email is skipped or never queued.
	await eventually(async () => {
		expect(await notificationRows(stack, reader)).toHaveLength(1)
	}, 30_000)
	await page.waitForTimeout(5_000)
	const deliveries = await stack.sql<{ status: string }>(
		`SELECT d.status FROM email_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.user_id = $1`,
		[reader.id],
	)
	expect(deliveries.every((row) => row.status === 'skipped')).toBe(true)
	expect(stack.emailsTo(reader.email)).toHaveLength(0)
	expect(await notificationRows(stack, reader)).toHaveLength(1)

	// Turning Email back on restores the saved choice without touching anything else.
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	await page.getByRole('button', { name: m.saveBar.save }).click()
	await expect(page.getByText(m.saveBar.saved)).toBeVisible()
	await expect(perSource).toBeEnabled()
	await expect(perSource).toHaveAttribute('aria-checked', 'true')
})

test('turning off all Subscription notifications confirms with the count and stops new notifications', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const first = await subscribe(page, reader, stack.feeds.create('all-a', 1))
	const second = await subscribe(page, reader, stack.feeds.create('all-b', 1))
	await notify(page, first)
	await notify(page, second)
	await page.goto('/settings?tab=notifications')
	await page.getByRole('button', { name: m.notify.turnOffAllButton }).click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(
		m.notify.turnOffAllTitle(2),
	)
	await dialog.getByRole('button', { name: m.notify.turnOffAllButton }).click()
	await expect(dialog).toBeHidden()
	await expect(
		page
			.getByRole('switch', { name: startsWith(m.notify.notifyFor(ANY)) })
			.first(),
	).toHaveAttribute('aria-checked', 'false')

	stack.feeds.add('all-a', 1)
	stack.feeds.add('all-b', 1)
	await stack.makeDue(first)
	await stack.makeDue(second)
	await eventually(async () => {
		const unread = await api<{ unreadTotal: number }>(
			page,
			'GET',
			`/feed/unread-total?userId=${reader.id}`,
		)
		expect(unread.unreadTotal).toBe(2)
	}, 30_000)
	expect(await notificationRows(stack, reader)).toHaveLength(0)
	expect(stack.emailsTo(reader.email)).toHaveLength(0)
})

test('email unsubscribe links: the page stops one Source, one-click stops Digest emails', async ({
	page,
	stack,
}) => {
	const reader = await signIn(page, stack)
	const rssLink = await subscribe(page, reader, stack.feeds.create('unsub', 1))
	await notify(page, rssLink)
	stack.feeds.add('unsub', 1)
	await stack.makeDue(rssLink)
	const [mail] = await emailsFor(stack, reader.email, 1)
	const pageLink = mail!.text!.match(
		/https?:\/\/\S+\/unsubscribe\?token=[^\s)>\]]+/,
	)?.[0]
	expect(pageLink).toBeTruthy()
	await page.goto(pageLink!)
	await expect(
		page.getByRole('heading', {
			name: m.emailUnsubscribeSourceQuestion('Fixture unsub'),
		}),
	).toBeVisible()
	await page.getByRole('button', { name: m.emailUnsubscribeStopEmails }).click()
	await expect(
		page.getByRole('heading', { name: m.emailUnsubscribeSourceDone }),
	).toBeVisible()
	await shot(page, 'unsubscribe-done')
	const [subscription] = await stack.sql<{
		notify: boolean
		notify_email: boolean
	}>('SELECT notify, notify_email FROM subscriptions WHERE user_id = $1', [
		reader.id,
	])
	expect(subscription).toEqual({ notify: true, notify_email: false })

	// One-click (RFC 8058) from a Digest email's List-Unsubscribe header.
	await stack.sql(
		`UPDATE subscriptions SET subscribed_at = now() - interval '1 hour' WHERE user_id = $1`,
		[reader.id],
	)
	await stack.sql(
		`UPDATE posts SET discovered_at = now() - interval '10 minutes' WHERE rss_link = $1`,
		[rssLink],
	)
	await api(page, 'PUT', '/settings/timezone', { timezone: 'UTC' })
	await api(page, 'PATCH', '/settings/digest', {
		enabled: true,
		frequency: 'daily',
		time: new Date(Date.now() - 5 * 60_000).toISOString().slice(11, 16),
		email: true,
	})
	const digestMail = await eventually(() => {
		const found = stack
			.emailsTo(reader.email)
			.find((candidate) =>
				candidate.subject?.includes(emails.digest.heading('daily')),
			)
		if (!found) throw new Error('no Digest email yet')
		return found
	}, 90_000)
	const oneClick = digestMail.headers!['List-Unsubscribe']!.slice(1, -1)
	const response = await page.request.post(oneClick, {
		form: { 'List-Unsubscribe': 'One-Click' },
	})
	expect(response.ok()).toBe(true)
	const settings = await api<{
		settings: { digest: { email: boolean; enabled: boolean } }
	}>(page, 'GET', '/settings')
	expect(settings.settings.digest).toMatchObject({
		enabled: true,
		email: false,
	})
})
