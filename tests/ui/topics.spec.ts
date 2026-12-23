import { test, expect, type Locator, type Page } from '@playwright/test'
import { watchDialogClosing } from './closing'
import { readerFixture, source } from './fixtures'
import { ANY, inOrder, m, startsWith } from '../copy'

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768
const column = (page: Page) =>
	page.getByRole('complementary', { name: m.subscriptions, exact: true })
const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const postRows = (page: Page) =>
	posts(page).getByRole('link', { name: startsWith(m.openPost(ANY)) })
/** The open Kind tab's list (the other tabs stay in the page, hidden). */
const panel = (page: Page) =>
	column(page).locator('[role="tabpanel"]:not([hidden])')
const topicRow = (page: Page, name: string) =>
	panel(page).locator(`[data-topic-row="${name}"]`)
const subscriptionRow = (page: Page, name: string) =>
	panel(page).locator(`[data-subscription-row="${name}"]`)
/** Topic and Subscription rows of the column's open Kind tab, in order. */
const columnNames = (page: Page) =>
	panel(page)
		.locator('li[data-topic-row], li[data-subscription-row]')
		.evaluateAll((items) =>
			items.map(
				(item) =>
					(item as HTMLElement).dataset.topicRow ??
					(item as HTMLElement).dataset.subscriptionRow,
			),
		)

/**
 * Engineering holds Practical Engineering (video, 1 unread) and Writing,
 * which holds Increment (2 unread). Works in Progress (1 unread) and
 * Material Matters (podcast, caught up) are at the root.
 */
const topics = {
	topics: [
		{ id: 'eng', parentId: null, name: 'Engineering', position: 0 },
		{ id: 'writing', parentId: 'eng', name: 'Writing', position: 0 },
	],
	places: {
		[source]: 'writing',
		'https://youtube.com/channel/practical': 'eng',
	},
}

/** Opens the reader with the Subscriptions column on screen (mobile: its list). */
async function openColumn(page: Page) {
	await page.goto(isMobile(page) ? '/?source=subscriptions' : '/')
	await expect(topicRow(page, 'Engineering')).toBeVisible()
}

/** Organize… lives in the Subscriptions sort menu, after Organized list. */
async function organize(page: Page) {
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await page.getByRole('menuitem', { name: m.topics.organizeItem }).click()
}

/** Opens the column's Filters popover; its switches are on the page. */
async function openFilters(page: Page) {
	await column(page).getByRole('button', { name: m.filterSources }).click()
	return page
}

/** Drags by mouse or real Chromium touch events, and checks the lifted row. */
async function dragRow(
	page: Page,
	from: Locator,
	to: Locator,
	{ capture, offsetY }: { capture?: string; offsetY?: number } = {},
) {
	await from.scrollIntoViewIfNeeded()
	await to.scrollIntoViewIfNeeded()
	const source = (await from.boundingBox())!
	const target = (await to.boundingBox())!
	const start = {
		x: source.x + source.width / 2,
		y: source.y + source.height / 2,
	}
	const finish = {
		x: target.x + target.width / 2,
		y: target.y + (offsetY ?? target.height / 2),
	}
	const preview = page.locator('[data-topic-drag-preview]')
	const capturePreview = async () => {
		if (!capture) return
		await expect
			.poll(async () =>
				Math.abs(((await preview.boundingBox())?.y ?? 0) - finish.y - 8),
			)
			.toBeLessThanOrEqual(1)
		await page.screenshot({ path: capture })
	}
	if (isMobile(page)) {
		const touch = await page.context().newCDPSession(page)
		try {
			await touch.send('Input.dispatchTouchEvent', {
				type: 'touchStart',
				touchPoints: [start],
			})
			await expect(preview).toBeVisible()
			await touch.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [finish],
			})
			await capturePreview()
			await touch.send('Input.dispatchTouchEvent', {
				type: 'touchEnd',
				touchPoints: [],
			})
		} finally {
			await touch.detach()
		}
	} else {
		await page.mouse.move(start.x, start.y)
		await page.mouse.down()
		await page.mouse.move(finish.x, finish.y, { steps: 8 })
		await page.mouse.move(finish.x, finish.y)
		await expect(preview).toBeVisible()
		await capturePreview()
		await page.mouse.up()
	}
	await expect(preview).toHaveCount(0)
}

test('the tree shows Topics with their unread totals, and the chevron is remembered', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	// No Post dates in the fixture: Newest posts ties fall back to the link.
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Writing',
		'Increment',
		'Practical Engineering',
		'Material Matters',
		'Works in Progress',
	])
	await expect(
		column(page).getByRole('link', {
			name: m.topics.openTopic('Engineering', 3),
		}),
	).toBeVisible()
	await column(page)
		.getByRole('button', { name: m.topics.collapse('Engineering') })
		.click()
	await expect(
		column(page).getByRole('tab', {
			name: `${m.all}: ${m.subscriptionCount(4)}`,
		}),
	).toBeVisible()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Material Matters',
		'Works in Progress',
	])
	await page.reload()
	await expect(
		column(page).getByRole('button', { name: m.topics.expand('Engineering') }),
	).toHaveAttribute('aria-expanded', 'false')
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Material Matters',
		'Works in Progress',
	])
})

test('a Topic opens the Posts of everything under it, read ones too, with Back and Mark all as read', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await column(page)
		.getByRole('link', { name: m.topics.openTopic('Engineering', 3) })
		.click()
	await expect(
		posts(page).getByRole('heading', { name: 'Engineering', level: 1 }),
	).toBeVisible()
	// Owner, 2026-12-08: a Topic lists read Posts too, like a Subscription.
	await expect(posts(page).getByText(m.postCount(4))).toBeVisible()
	await expect(postRows(page)).toHaveCount(4)
	if (!isMobile(page))
		await expect(
			posts(page).getByRole('link', { name: m.backToNewPosts }),
		).toBeVisible()

	await posts(page).getByRole('button', { name: m.markAllAsRead }).click()
	await expect(
		page.locator('[data-undo-toast]').getByText(m.postsMarkedRead(3)),
	).toBeVisible()
	await expect(postRows(page)).toHaveCount(4)
	await expect(
		posts(page).getByRole('button', { name: m.markAllAsRead }),
	).toBeDisabled()
	await page.getByRole('button', { name: m.undo }).click()
	await expect(postRows(page)).toHaveCount(4)
	await expect(
		posts(page).getByRole('button', { name: m.markAllAsRead }),
	).toBeEnabled()

	// The Unread filter hides the read one, and has its control here (as in a Subscription).
	await posts(page).getByRole('button', { name: m.filterPosts }).click()
	await page.getByRole('switch', { name: m.unreadOnly }).click()
	await expect(postRows(page)).toHaveCount(3)
	await page.getByRole('button', { name: m.clearFilters }).click()
	await expect(postRows(page)).toHaveCount(4)
})

test('sorting stays inside each level with Topics first; filters hide empty Topics and search opens parents', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await page.getByRole('menuitemradio', { name: m.titleAZ }).click()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Writing',
		'Increment',
		'Practical Engineering',
		'Material Matters',
		'Works in Progress',
	])

	await column(page)
		.getByRole('tab', { name: startsWith(m.video) })
		.click()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Practical Engineering',
	])
	await expect(
		topicRow(page, 'Engineering').getByRole('link'),
	).toHaveAccessibleName(m.topics.openTopic('Engineering', 3))
	await column(page)
		.getByRole('tab', { name: startsWith(m.all) })
		.click()

	await column(page)
		.getByRole('button', { name: m.topics.collapse('Engineering') })
		.click()
	await column(page)
		.getByRole('searchbox', { name: m.searchSourceTitles })
		.fill('incre')
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Writing',
		'Increment',
	])
	await column(page)
		.getByRole('searchbox', { name: m.searchSourceTitles })
		.fill('')

	const filters = await openFilters(page)
	await filters.getByRole('switch', { name: m.unreadOnly }).click()
	await page.keyboard.press('Escape')
	expect(await columnNames(page)).toEqual(['Engineering', 'Works in Progress'])
})

test('Show Topics off shows a flat list with Topic paths and leaves Organized list for Newest posts', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await page
		.getByRole('menuitemradio', { name: m.topics.organizedList })
		.click()
	await expect(
		column(page).getByRole('button', { name: m.sortSources }),
	).toHaveText(inOrder(m.topics.organizedList))

	const filters = await openFilters(page)
	await filters.getByRole('switch', { name: m.topics.showTopics }).click()
	await page.keyboard.press('Escape')
	await expect(panel(page).locator('[data-topic-row]')).toHaveCount(0)
	await expect(
		subscriptionRow(page, 'Increment').locator('[data-topic-path]'),
	).toHaveText('Engineering › Writing')
	await expect(
		column(page).getByRole('button', { name: m.sortSources }),
	).toHaveText(inOrder(m.newestPosts))
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await expect(
		page.getByRole('menuitemradio', { name: inOrder(m.topics.organizedList) }),
	).toHaveAttribute('aria-disabled', 'true')
	await page.keyboard.press('Escape')

	await page.reload()
	await expect(
		panel(page).locator('[data-subscription-row]').first(),
	).toBeVisible()
	await expect(panel(page).locator('[data-topic-row]')).toHaveCount(0)
	const again = await openFilters(page)
	await again.getByRole('switch', { name: m.topics.showTopics }).click()
	await page.keyboard.press('Escape')
	await expect(topicRow(page, 'Engineering')).toBeVisible()
	await expect(
		column(page).getByRole('button', { name: m.sortSources }),
	).toHaveText(inOrder(m.newestPosts))
})

test('row menus create, rename and move in place; Delete confirms and keeps every Subscription', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)

	await column(page)
		.getByRole('button', {
			name: m.subscriptionActionsFor('Works in Progress'),
		})
		.click()
	await page.getByRole('menuitem', { name: m.topics.moveTo }).click()
	await page.getByRole('menuitem', { name: m.topics.newTopicEllipsis }).click()
	await column(page)
		.getByRole('textbox', { name: m.topics.newTopicName })
		.fill('Cities')
	await page.keyboard.press('Enter')
	await expect(topicRow(page, 'Cities')).toBeVisible()
	expect(await columnNames(page)).toContain('Works in Progress')
	expect(fixture.topics().subscriptionsUnder('topic-1')).toEqual([
		'https://worksinprogress.co/feed',
	])

	await column(page)
		.getByRole('button', { name: m.topics.actionsFor('Writing') })
		.click()
	await page.getByRole('menuitem', { name: m.topics.rename }).click()
	await column(page)
		.getByRole('textbox', { name: m.topics.topicName })
		.fill('Essays')
	await page.keyboard.press('Enter')
	await expect(topicRow(page, 'Essays')).toBeVisible()

	await column(page)
		.getByRole('button', { name: m.subscriptionActionsFor('Material Matters') })
		.click()
	await page.getByRole('menuitem', { name: m.topics.moveTo }).click()
	await page.getByRole('menuitemradio', { name: 'Essays' }).click()
	await expect(
		topicRow(page, 'Essays').locator('xpath=following-sibling::li[1]'),
	).toHaveAttribute('data-subscription-row', /Increment|Material Matters/)

	await column(page)
		.getByRole('button', { name: m.topics.actionsFor('Engineering') })
		.click()
	await page.getByRole('menuitem', { name: m.topics.deleteTopic }).click()
	const confirm = page.getByRole('dialog', {
		name: m.topics.deleteTitle('Engineering'),
	})
	await expect(confirm).toContainText(m.topics.deleteDescription(1, 1))
	await confirm.getByRole('button', { name: m.topics.deleteTopic }).click()
	await expect(topicRow(page, 'Engineering')).toHaveCount(0)
	await expect(topicRow(page, 'Essays')).toBeVisible()
	await expect(subscriptionRow(page, 'Practical Engineering')).toBeVisible()
	expect(fixture.topicRequests).toContain('DELETE /topics/eng')
})

test('drag and drop moves a Subscription into a Topic and a Topic to the top level', async ({
	page,
}, info) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await dragRow(
		page,
		subscriptionRow(page, 'Works in Progress'),
		topicRow(page, 'Writing'),
		{ capture: info.outputPath('column-drag.png') },
	)
	await expect
		.poll(() => fixture.topics().subscriptionsUnder('writing'))
		.toContain('https://worksinprogress.co/feed')
	await dragRow(
		page,
		topicRow(page, 'Writing'),
		subscriptionRow(page, 'Material Matters'),
	)
	await expect.poll(() => fixture.topics().topic('writing').parentId).toBeNull()
})

test('in Organized list a drop between rows sets the order', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await page
		.getByRole('menuitemradio', { name: m.topics.organizedList })
		.click()
	expect((await columnNames(page)).slice(-2)).toEqual([
		'Works in Progress',
		'Material Matters',
	])
	await dragRow(
		page,
		subscriptionRow(page, 'Material Matters'),
		subscriptionRow(page, 'Works in Progress'),
		{ offsetY: 2 },
	)
	await expect
		.poll(async () => (await columnNames(page)).slice(-2))
		.toEqual(['Material Matters', 'Works in Progress'])
	expect(fixture.topicRequests).toEqual(['POST /topics/subscriptions/move'])
})

test('dragging in the structure dialog changes the draft until Save', async ({
	page,
}, info) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await organize(page)
	const dialog = page.locator('[data-structure-dialog]')
	const row = (name: string) => dialog.locator(`[data-structure-row="${name}"]`)
	await dragRow(page, row('Works in Progress'), row('Writing'), {
		capture: info.outputPath('structure-drag.png'),
	})
	await expect(row('Works in Progress')).toContainText(m.topics.tagMoved)
	expect(fixture.topicRequests).toEqual([])
	await dialog.getByRole('button', { name: m.topics.save }).click()
	await expect(dialog).toHaveCount(0)
	expect(fixture.topics().subscriptionsUnder('writing')).toContain(
		'https://worksinprogress.co/feed',
	)
})

test('the structure dialog and the Topic delete confirm keep their content while they animate closed', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await organize(page)
	const dialog = page.locator('[data-structure-dialog]')
	await expect(dialog.locator('[data-structure-row]').first()).toBeVisible()
	let frames = watchDialogClosing(page)
	await dialog.getByRole('button', { name: m.topics.cancel }).click()
	expect(await frames).toHaveLength(1)

	await column(page)
		.getByRole('button', { name: m.topics.actionsFor('Engineering') })
		.click()
	await page.getByRole('menuitem', { name: m.topics.deleteTopic }).click()
	const confirm = page.getByRole('dialog', {
		name: m.topics.deleteTitle('Engineering'),
	})
	await expect(confirm).toBeVisible()
	frames = watchDialogClosing(page)
	await confirm.getByRole('button', { name: m.topics.keepTopic }).click()
	expect(await frames).toHaveLength(1)
})

test('a structure draft stays open when another tab changes the Topics', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await organize(page)
	const dialog = page.locator('[data-structure-dialog]')
	await dialog.getByRole('button', { name: m.topics.newTopic }).click()
	await dialog
		.getByRole('textbox', { name: m.topics.newTopicName })
		.fill('New reads')
	await page.keyboard.press('Enter')
	const changed = await page.evaluate(
		async () => (await fetch('/api/topics/writing', { method: 'DELETE' })).ok,
	)
	expect(changed).toBe(true)
	await dialog.getByRole('button', { name: m.topics.save }).click()
	await expect(dialog.getByRole('alert')).toContainText(
		m.errors.staleTopicStructure,
	)
	await expect(dialog.locator('[data-structure-row="New reads"]')).toBeVisible()
	expect(fixture.topics().topics.map(({ name }) => name)).toEqual([
		'Engineering',
	])
})

test('the structure dialog keeps a draft until Save, asks before discarding and names deleted Topics', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await organize(page)
	const dialog = page.locator('[data-structure-dialog]')
	await expect(
		dialog.getByRole('heading', { name: m.topics.structureTitle }),
	).toBeVisible()
	await expect(
		dialog.getByRole('button', { name: m.topics.save }),
	).toBeDisabled()

	await dialog.getByRole('button', { name: m.topics.newTopic }).click()
	await dialog
		.getByRole('textbox', { name: m.topics.newTopicName })
		.fill('Later reads')
	await page.keyboard.press('Enter')
	await expect(
		dialog.locator('[data-structure-row="Later reads"]'),
	).toContainText(m.topics.tagNew)
	await expect(dialog.getByText(m.topics.unsavedChanges(1))).toBeVisible()

	await dialog.getByRole('button', { name: m.topics.cancel }).click()
	const discard = page.getByRole('dialog', { name: m.topics.discardTitle })
	await discard.getByRole('button', { name: m.topics.keepEditing }).click()
	await expect(
		dialog.locator('[data-structure-row="Later reads"]'),
	).toBeVisible()

	await dialog
		.getByRole('button', { name: m.topics.actionsFor('Writing') })
		.click()
	await page.getByRole('menuitem', { name: m.topics.delete }).click()
	await expect(dialog.locator('[data-deleted-topic="Writing"]')).toBeVisible()
	await expect(
		dialog.locator('[data-structure-row="Increment"]'),
	).toContainText(m.topics.tagMoved)
	await dialog.getByRole('button', { name: m.topics.save }).click()
	const confirm = page.getByRole('dialog', {
		name: m.topics.deleteOnSaveTitle(1),
	})
	await expect(confirm).toContainText(
		m.topics.deleteOnSaveDescription(['Writing']),
	)
	expect(fixture.topicRequests).toEqual([])
	await confirm.getByRole('button', { name: m.topics.deleteAndSave }).click()
	await expect(dialog).toHaveCount(0)
	expect(fixture.topicRequests).toEqual(['PUT /topics'])
	await expect(topicRow(page, 'Writing')).toHaveCount(0)
	await expect(topicRow(page, 'Later reads')).toBeVisible()
})

test('Topic actions answer to the keys the reader gives them', async ({
	page,
	isMobile: mobile,
}) => {
	test.skip(mobile, 'Shortcuts are for devices with a fine pointer')
	await readerFixture(page, {
		topics,
		shortcuts: {
			'topics.toggle': 'x',
			'topics.show': 't',
			'topics.organize': 'e',
		},
	})
	await page.goto('/?source=topic%3Aeng')
	await expect(
		posts(page).getByRole('heading', { name: 'Engineering', level: 1 }),
	).toBeVisible()
	await page.keyboard.press('x')
	await expect(
		column(page).getByRole('button', { name: m.topics.expand('Engineering') }),
	).toBeVisible()
	await page.keyboard.press('x')
	await expect(
		column(page).getByRole('button', {
			name: m.topics.collapse('Engineering'),
		}),
	).toBeVisible()
	await page.keyboard.press('t')
	await expect(panel(page).locator('[data-topic-row]')).toHaveCount(0)
	await page.keyboard.press('t')
	await expect(topicRow(page, 'Engineering')).toBeVisible()
	await page.keyboard.press('e')
	const dialog = page.locator('[data-structure-dialog]')
	await expect(
		dialog.locator('[data-structure-row="Engineering"]'),
	).toHaveAttribute('aria-selected', 'true')
	await page.keyboard.press('Escape')
	await expect(dialog).toHaveCount(0)
	await column(page).getByRole('button', { name: m.sortSources }).click()
	await expect(
		page.getByRole('menuitem', { name: m.topics.organizeItem }).locator('kbd'),
	).toHaveText(['e'])
	await page.keyboard.press('Escape')
})

test(
	'review the Topic tree, the flat list, a row menu and the structure dialog',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { topics })
		await page.goto(
			isMobile(page) ? '/?source=subscriptions' : '/?source=topic%3Aeng',
		)
		await expect(topicRow(page, 'Engineering')).toBeVisible()
		await page.screenshot({ path: info.outputPath('topic-tree.png') })
		await column(page)
			.getByRole('button', { name: m.topics.actionsFor('Engineering') })
			.click()
		await page.getByRole('menuitem', { name: m.topics.moveTo }).click()
		await expect(
			page.getByRole('menuitemradio', { name: m.topics.topLevel, exact: true }),
		).toBeInViewport({ ratio: 1 })
		await page.screenshot({ path: info.outputPath('topic-menu.png') })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		const filters = await openFilters(page)
		await filters.getByRole('switch', { name: m.topics.showTopics }).click()
		await page.screenshot({ path: info.outputPath('show-topics-off.png') })
		await filters.getByRole('button', { name: m.closeFilters }).click()
		await expect(
			filters.getByRole('switch', { name: m.topics.showTopics }),
		).toBeHidden()
		await page.screenshot({ path: info.outputPath('flat-list.png') })
		await organize(page)
		const dialog = page.locator('[data-structure-dialog]')
		await dialog
			.getByRole('button', { name: m.topics.actionsFor('Writing') })
			.click()
		await page.getByRole('menuitem', { name: m.topics.delete }).click()
		const save = dialog.getByRole('button', {
			name: m.topics.save,
			exact: true,
		})
		await expect(save).toHaveClass(/bg-danger/)
		const dangerColor = await save.evaluate((button) => {
			const sample = document.createElement('span')
			sample.hidden = true
			sample.style.backgroundColor = 'var(--color-danger)'
			button.after(sample)
			const color = getComputedStyle(sample).backgroundColor
			sample.remove()
			return color
		})
		await expect(save).toHaveCSS('background-color', dangerColor)
		await page.screenshot({ path: info.outputPath('structure-dialog.png') })
	},
)
