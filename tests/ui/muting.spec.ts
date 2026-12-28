import { expect, test, type Page } from './test'
import { m } from '../copy'
import { paste } from './clipboard'
import { watchDialogClosing } from './closing'
import { readerFixture, source } from './fixtures'
import { connectLiveEvents } from './live-events'

/** Mute rules (Settings → Muting and the menus), Show muted and Hide Shorts. */

const craft = 'The quiet craft of maintaining software'
const youtube = 'https://youtube.com/channel/practical'
const listOf = (rssLink: string) => `/?source=${encodeURIComponent(rssLink)}`

async function openReader(
	page: Page,
	path: string,
	options: Parameters<typeof readerFixture>[1] = {},
) {
	const fixture = await readerFixture(page, options)
	await connectLiveEvents(page, fixture)
	await page.goto(path)
	return fixture
}
const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const toast = (page: Page, message: string) =>
	page.getByRole('region', { name: m.toast.region }).getByText(message)
const ruleForm = (page: Page) =>
	page.getByRole('dialog', { name: m.muting.newTitle })

async function showMuted(page: Page) {
	await posts(page).getByRole('button', { name: m.filterPosts }).click()
	await page.getByRole('switch', { name: m.muting.showMuted }).click()
	await page.keyboard.press('Escape')
}

test(
	'a Post’s menu mutes posts like it; Show muted says why, and Unmute brings one back',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await openReader(page, listOf(source))
		const row = posts(page).getByRole('link', { name: m.openPost(craft) })
		await expect(row).toBeVisible()
		await posts(page)
			.getByRole('button', { name: m.postOptions(craft) })
			.click()
		await page.screenshot({ path: info.outputPath('post-menu.png') })
		await page.getByRole('menuitem', { name: m.muting.likeThis }).click()
		const form = ruleForm(page)
		await expect(form.getByLabel(m.muting.scope)).toHaveValue(
			`subscription:${source}`,
		)
		await form.getByLabel(m.muting.phrase).fill('Quiet craft')
		await page.screenshot({ path: info.outputPath('rule-form.png') })
		await form.getByRole('button', { name: m.muting.addRule }).click()
		await expect(
			toast(page, m.toast.ruleCreated('Quiet craft', 1)),
		).toBeVisible()
		await expect(row).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('rule-toast.png') })

		await showMuted(page)
		await expect(row).toBeVisible()
		await expect(
			posts(page).getByText(m.muting.mutedBy('Quiet craft')).last(),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('muted-row.png') })
		await row.click()
		const open = page.locator('[data-reader]')
		await expect(open.getByText(m.muting.mutedBy('Quiet craft'))).toBeVisible()
		await page.screenshot({ path: info.outputPath('muted-post.png') })
		await open.getByRole('button', { name: m.muting.unmute }).click()
		await expect(toast(page, m.toast.postUnmuted)).toBeVisible()
		await expect(open.locator('[data-muted]')).toHaveCount(0)
	},
)

test('Undo brings the Posts a new rule muted back as unread', async ({
	page,
}) => {
	const { server } = await openReader(page, listOf(source))
	await posts(page)
		.getByRole('button', { name: m.unsubscribeSource('Increment') })
		.click()
	await page.getByRole('menuitem', { name: m.muting.likeThis }).click()
	await ruleForm(page).getByLabel(m.muting.phrase).fill('craft')
	await page.keyboard.press('Enter')
	const row = posts(page).getByRole('link', { name: m.openPost(craft) })
	await expect(row).toHaveCount(0)
	expect(server.unreadTotal()).toBe(3)
	await page
		.getByRole('region', { name: m.toast.region })
		.getByRole('button', { name: m.undo })
		.click()
	await expect(row).toBeVisible()
	expect(server.unreadTotal()).toBe(4)
})

test('a list whose Posts are all muted says how to see them', async ({
	page,
}) => {
	const { server } = await openReader(page, listOf(youtube))
	await expect(posts(page).locator('[data-post-id]')).toHaveCount(1)
	server.answer({
		method: 'POST',
		path: '/mute-rules',
		body: {
			phrase: 'bridge',
			field: 'title',
			scope: { kind: 'all' },
			duration: 'forever',
		},
	})
	await page.reload()
	await expect(posts(page).getByText(m.muting.allMuted)).toBeVisible()
	await showMuted(page)
	await expect(posts(page).locator('[data-post-id]')).toHaveCount(1)
})

test(
	'Settings → Muting lists, edits and deletes rules',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { server } = await openReader(page, '/settings?tab=muting', {
			topics: {
				topics: [{ id: 'craft', parentId: null, name: 'Craft', position: 0 }],
				places: { [source]: 'craft' },
			},
		})
		await expect(page.getByText(m.muting.noRules)).toBeVisible()
		await page.getByRole('button', { name: m.muting.newRule }).click()
		const form = ruleForm(page)
		await form.getByRole('button', { name: m.muting.addRule }).click()
		await expect(form.getByRole('alert')).toHaveText(m.errors.invalidMuteRule)
		await form.getByLabel(m.muting.phrase).focus()
		await paste(page, '  the  quiet\ncraft')
		await expect(form.getByLabel(m.muting.phrase)).toHaveValue(
			'the quiet craft',
		)
		await form.getByLabel(m.muting.scope).selectOption('topic:craft')
		await form.getByLabel(m.muting.duration).selectOption('7d')
		const closing = watchDialogClosing(page)
		await form.getByRole('button', { name: m.muting.addRule }).click()
		// Saving is the only change before it closes.
		expect((await closing).length).toBeLessThanOrEqual(2)
		server.answer({
			method: 'POST',
			path: '/mute-rules',
			body: {
				phrase: 'sponsored',
				field: 'titleAndText',
				scope: { kind: 'subscription', rssLink: youtube },
				duration: 'forever',
			},
		})
		await page.reload()
		const rules = page.locator('[data-mute-rule]')
		await expect(rules).toHaveCount(2)
		await expect(rules.nth(1)).toContainText(m.muting.inTopic('Craft'))
		await expect(rules.nth(1)).toContainText(m.muting.mutedCount(1))
		await page.screenshot({ path: info.outputPath('muting-tab.png') })

		const menu = page.getByRole('button', {
			name: m.muting.actionsFor('the quiet craft'),
		})
		await menu.click()
		await page.getByRole('menuitem', { name: m.muting.edit }).click()
		const edit = page.getByRole('dialog', { name: m.muting.editTitle })
		await edit.getByLabel(m.muting.phrase).fill('quiet')
		await edit.getByRole('button', { name: m.muting.saveRule }).click()
		await expect(rules.nth(1)).toContainText(m.muting.quoted('quiet'))

		await page
			.getByRole('button', { name: m.muting.actionsFor('quiet') })
			.click()
		await page.getByRole('menuitem', { name: m.muting.deleteRule }).click()
		const confirm = page.getByRole('dialog', {
			name: m.muting.deleteConfirm('quiet'),
		})
		await expect(confirm).toBeVisible()
		await page.screenshot({ path: info.outputPath('delete-rule.png') })
		const gone = watchDialogClosing(page)
		await confirm.getByRole('button', { name: m.muting.deleteRule }).click()
		expect(await gone).toHaveLength(1)
		await expect(rules).toHaveCount(1)
	},
)

test('closing the rule form with something typed asks first', async ({
	page,
}) => {
	await openReader(page, '/settings?tab=muting')
	await page.getByRole('button', { name: m.muting.newRule }).click()
	const form = ruleForm(page)
	await form.getByLabel(m.muting.phrase).fill('giveaway')
	await page.keyboard.press('Escape')
	const question = page.getByRole('dialog', { name: m.saveBar.leaveTitle })
	await question.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(question).toHaveCount(0)
	await expect(form.getByLabel(m.muting.phrase)).toHaveValue('giveaway')
	await page.keyboard.press('Escape')
	await question.getByRole('button', { name: m.saveBar.discardChanges }).click()
	await expect(page.getByRole('dialog')).toHaveCount(0)
})

test(
	'Hide Shorts mutes a YouTube Subscription’s Shorts, and Undo turns it off',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { server } = await openReader(page, listOf(youtube), {
			media: {},
			mediaLinks: { bridges: 'https://www.youtube.com/shorts/bridgesAbcd' },
		})
		const row = posts(page).locator('[data-post-id="bridges"]')
		await expect(row).toBeVisible()
		const menu = posts(page).getByRole('button', {
			name: m.unsubscribeSource('Practical Engineering'),
		})
		const hide = page.getByRole('menuitemcheckbox', {
			name: m.muting.hideShorts,
		})
		await menu.click()
		await hide.click()
		await expect(
			toast(page, m.toast.shortsHidden('Practical Engineering', 1)),
		).toBeVisible()
		await expect(row).toHaveCount(0)
		await showMuted(page)
		await expect(row.locator('[data-muted]')).toHaveText(m.muting.short)
		await menu.click()
		await expect(hide).toBeChecked()
		await page.screenshot({ path: info.outputPath('hide-shorts.png') })
		await page.keyboard.press('Escape')
		await page
			.getByRole('region', { name: m.toast.region })
			.getByRole('button', { name: m.undo })
			.click()
		await expect(row.locator('[data-muted]')).toHaveCount(0)
		await expect.poll(() => server.unreadTotal()).toBe(4)
		await menu.click()
		await expect(hide).not.toBeChecked()
	},
)
