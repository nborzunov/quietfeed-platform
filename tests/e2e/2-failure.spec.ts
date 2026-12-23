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
import { m } from '../copy'

/*
 * Kills Redis and one API instance mid-run. Runs last: it restores both, but
 * other scenarios should not share its timing.
 */
test('Redis and one API instance die: reading continues, live updates fall back to polling, nothing is duplicated, and missed deliveries are reconciled', async ({
	page,
	stack,
}) => {
	test.setTimeout(240_000)
	const reader = await signIn(page, stack)
	const rssLink = await subscribe(page, reader, stack.feeds.create('outage', 2))
	await api(page, 'PATCH', '/settings/subscriptions/notify', {
		rssLink,
		notify: true,
		email: true,
	})
	const bell = page.locator('[data-feed-bell]')
	const streams: number[] = []
	page.on('response', (response) => {
		if (response.url().includes('/api/events')) streams.push(response.status())
	})
	await page.goto(sourceUrl(rssLink))
	await expect(bell).toHaveAttribute('aria-label', m.notifyFeed.bell(0))
	await eventually(() => expect(streams).toContain(200))

	stack.redis.stop()
	stack.apis[0]!.kill()

	// Reading still works through the surviving instance.
	await page.reload()
	await expect(page.getByText(m.postCount(2), { exact: true })).toBeVisible()
	const ready = await fetch(`${stack.apis[1]!.url}/health/ready`).then((r) =>
		r.json(),
	)
	expect(ready).toMatchObject({ status: 'degraded', redis: 'down' })
	await eventually(() => expect(streams).toContain(503), 30_000)

	// A refresh while Redis is down stores the notification and its pending email.
	const [title] = stack.feeds.add('outage', 1)
	await stack.clearCooldown(rssLink)
	await page.getByRole('button', { name: m.refresh }).click()
	// No live event says what arrived, so the refresh itself offers the new Post.
	const bar = page.locator('[data-new-posts]')
	await expect(bar).toContainText(m.live.newPosts(1))
	await bar.click()
	await expect(
		page.getByRole('link', { name: m.openPost(title) }),
	).toBeVisible()
	// No live event arrives; the fallback (focus here, or the 60 s poll) catches up.
	await page.evaluate(() => window.dispatchEvent(new Event('focus')))
	await expect(bell).toHaveAttribute('aria-label', m.notifyFeed.bell(1), {
		timeout: 70_000,
	})
	await page.screenshot({ path: test.info().outputPath('outage-polling.png') })
	const pending = await stack.sql<{ status: string }>(
		`SELECT d.status FROM email_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.user_id = $1`,
		[reader.id],
	)
	expect(pending.map((row) => row.status)).toEqual(['pending'])
	expect(stack.emailsTo(reader.email)).toHaveLength(0)

	// Recovery: Redis returns, the killed instance restarts.
	await stack.redis.resume()
	await stack.apis[0]!.start()
	const [mail] = await eventually(() => {
		const mails = stack.emailsTo(reader.email)
		if (mails.length === 0) throw new Error('not reconciled yet')
		return mails
	}, 90_000)
	expect(mail!.subject).toContain(title)

	// The stream reconnects and live updates resume.
	await page.evaluate(() => window.dispatchEvent(new Event('focus')))
	await eventually(() => {
		const last = streams.at(-1)
		expect(last).toBe(200)
	}, 60_000)
	const [next] = stack.feeds.add('outage', 1)
	await stack.makeDue(rssLink)
	await expect(bell).toHaveAttribute('aria-label', m.notifyFeed.bell(2), {
		timeout: 45_000,
	})
	await expect(bar).toContainText(m.live.newPosts(1))

	// Nothing duplicated: one notification and one email per Post.
	await page.waitForTimeout(6_000)
	const rows = await notificationRows(stack, reader)
	expect(rows.map((row) => row.type)).toEqual(['new_post', 'new_post'])
	const mails = stack.emailsTo(reader.email)
	expect(mails.map((m) => m.subject).sort()).toEqual(
		[expect.stringContaining(title), expect.stringContaining(next)].sort(),
	)
	expect(mails).toHaveLength(2)
	const deliveries = await stack.sql<{ status: string }>(
		`SELECT d.status FROM email_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.user_id = $1`,
		[reader.id],
	)
	expect(deliveries.map((row) => row.status)).toEqual(['sent', 'sent'])
})
