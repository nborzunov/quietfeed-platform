import { test, expect, type Locator, type Page } from '@playwright/test'
import { watchDialogClosing } from './closing'
import { readerFixture, source } from './fixtures'

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768
const column = (page: Page) =>
	page.getByRole('complementary', { name: 'Subscriptions', exact: true })
const posts = (page: Page) => page.getByRole('region', { name: 'Posts' })
const postRows = (page: Page) =>
	posts(page).getByRole('link', { name: /^Open post:/ })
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
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await page.getByRole('menuitem', { name: /Organize Subscriptions…/ }).click()
}

/** Opens the column's Filters popover; its switches are on the page. */
async function openFilters(page: Page) {
	await column(page).getByRole('button', { name: 'Filter sources' }).click()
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
			name: 'Open the Topic Engineering, 3 unread',
		}),
	).toBeVisible()
	await column(page)
		.getByRole('button', { name: 'Collapse Engineering' })
		.click()
	await expect(
		column(page).getByRole('tab', { name: 'All: 4 Subscriptions' }),
	).toBeVisible()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Material Matters',
		'Works in Progress',
	])
	await page.reload()
	await expect(
		column(page).getByRole('button', { name: 'Expand Engineering' }),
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
		.getByRole('link', { name: 'Open the Topic Engineering, 3 unread' })
		.click()
	await expect(
		posts(page).getByRole('heading', { name: 'Engineering', level: 1 }),
	).toBeVisible()
	// Owner, 2026-12-08: a Topic lists read Posts too, like a Subscription.
	await expect(posts(page).getByText('4 Posts')).toBeVisible()
	await expect(postRows(page)).toHaveCount(4)
	if (!isMobile(page))
		await expect(
			posts(page).getByRole('link', { name: 'Back to New posts' }),
		).toBeVisible()

	await posts(page).getByRole('button', { name: 'Mark all as read' }).click()
	await expect(
		page.locator('[data-undo-toast]').getByText('3 Posts marked as read'),
	).toBeVisible()
	await expect(postRows(page)).toHaveCount(4)
	await expect(
		posts(page).getByRole('button', { name: 'Mark all as read' }),
	).toBeDisabled()
	await page.getByRole('button', { name: 'Undo' }).click()
	await expect(postRows(page)).toHaveCount(4)
	await expect(
		posts(page).getByRole('button', { name: 'Mark all as read' }),
	).toBeEnabled()

	// The Unread filter hides the read one, and has its control here (as in a Subscription).
	await posts(page).getByRole('button', { name: 'Filter posts' }).click()
	await page.getByRole('switch', { name: 'Unread only' }).click()
	await expect(postRows(page)).toHaveCount(3)
	await page.getByRole('button', { name: 'Clear filters' }).click()
	await expect(postRows(page)).toHaveCount(4)
})

test('sorting stays inside each level with Topics first; filters hide empty Topics and search opens parents', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await page.getByRole('menuitemradio', { name: 'Title A–Z' }).click()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Writing',
		'Increment',
		'Practical Engineering',
		'Material Matters',
		'Works in Progress',
	])

	await column(page)
		.getByRole('tab', { name: /^Video/ })
		.click()
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Practical Engineering',
	])
	await expect(
		topicRow(page, 'Engineering').getByRole('link'),
	).toHaveAccessibleName('Open the Topic Engineering, 3 unread')
	await column(page).getByRole('tab', { name: /^All/ }).click()

	await column(page)
		.getByRole('button', { name: 'Collapse Engineering' })
		.click()
	await column(page)
		.getByRole('searchbox', { name: 'Search source titles' })
		.fill('incre')
	expect(await columnNames(page)).toEqual([
		'Engineering',
		'Writing',
		'Increment',
	])
	await column(page)
		.getByRole('searchbox', { name: 'Search source titles' })
		.fill('')

	const filters = await openFilters(page)
	await filters.getByRole('switch', { name: 'Unread only' }).click()
	await page.keyboard.press('Escape')
	expect(await columnNames(page)).toEqual(['Engineering', 'Works in Progress'])
})

test('Show Topics off shows a flat list with Topic paths and leaves Organized list for Newest posts', async ({
	page,
}) => {
	await readerFixture(page, { topics })
	await openColumn(page)
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await page.getByRole('menuitemradio', { name: 'Organized list' }).click()
	await expect(
		column(page).getByRole('button', { name: 'Sort sources' }),
	).toHaveText(/Organized list/)

	const filters = await openFilters(page)
	await filters.getByRole('switch', { name: 'Show Topics' }).click()
	await page.keyboard.press('Escape')
	await expect(panel(page).locator('[data-topic-row]')).toHaveCount(0)
	await expect(
		subscriptionRow(page, 'Increment').locator('[data-topic-path]'),
	).toHaveText('Engineering › Writing')
	await expect(
		column(page).getByRole('button', { name: 'Sort sources' }),
	).toHaveText(/Newest posts/)
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await expect(
		page.getByRole('menuitemradio', { name: /Organized list/ }),
	).toHaveAttribute('aria-disabled', 'true')
	await page.keyboard.press('Escape')

	await page.reload()
	await expect(
		panel(page).locator('[data-subscription-row]').first(),
	).toBeVisible()
	await expect(panel(page).locator('[data-topic-row]')).toHaveCount(0)
	const again = await openFilters(page)
	await again.getByRole('switch', { name: 'Show Topics' }).click()
	await page.keyboard.press('Escape')
	await expect(topicRow(page, 'Engineering')).toBeVisible()
	await expect(
		column(page).getByRole('button', { name: 'Sort sources' }),
	).toHaveText(/Newest posts/)
})

test('row menus create, rename and move in place; Delete confirms and keeps every Subscription', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)

	await column(page)
		.getByRole('button', { name: 'Subscription actions for Works in Progress' })
		.click()
	await page.getByRole('menuitem', { name: 'Move to…' }).click()
	await page.getByRole('menuitem', { name: 'New Topic…' }).click()
	await column(page)
		.getByRole('textbox', { name: 'New Topic name' })
		.fill('Cities')
	await page.keyboard.press('Enter')
	await expect(topicRow(page, 'Cities')).toBeVisible()
	expect(await columnNames(page)).toContain('Works in Progress')
	expect(fixture.topics().subscriptionsUnder('topic-1')).toEqual([
		'https://worksinprogress.co/feed',
	])

	await column(page)
		.getByRole('button', { name: 'Topic actions for Writing' })
		.click()
	await page.getByRole('menuitem', { name: 'Rename' }).click()
	await column(page).getByRole('textbox', { name: 'Topic name' }).fill('Essays')
	await page.keyboard.press('Enter')
	await expect(topicRow(page, 'Essays')).toBeVisible()

	await column(page)
		.getByRole('button', { name: 'Subscription actions for Material Matters' })
		.click()
	await page.getByRole('menuitem', { name: 'Move to…' }).click()
	await page.getByRole('menuitemradio', { name: 'Essays' }).click()
	await expect(
		topicRow(page, 'Essays').locator('xpath=following-sibling::li[1]'),
	).toHaveAttribute('data-subscription-row', /Increment|Material Matters/)

	await column(page)
		.getByRole('button', { name: 'Topic actions for Engineering' })
		.click()
	await page.getByRole('menuitem', { name: 'Delete Topic' }).click()
	const confirm = page.getByRole('dialog', {
		name: 'Delete the Topic “Engineering”?',
	})
	await expect(confirm).toContainText(
		'Its 1 Topic and 1 Subscription move up one level. You stay subscribed to every Source.',
	)
	await confirm.getByRole('button', { name: 'Delete Topic' }).click()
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
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await page.getByRole('menuitemradio', { name: 'Organized list' }).click()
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
	await expect(row('Works in Progress')).toContainText('Moved')
	expect(fixture.topicRequests).toEqual([])
	await dialog.getByRole('button', { name: 'Save' }).click()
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
	await dialog.getByRole('button', { name: 'Cancel' }).click()
	expect(await frames).toHaveLength(1)

	await column(page)
		.getByRole('button', { name: 'Topic actions for Engineering' })
		.click()
	await page.getByRole('menuitem', { name: 'Delete Topic' }).click()
	const confirm = page.getByRole('dialog', {
		name: 'Delete the Topic “Engineering”?',
	})
	await expect(confirm).toBeVisible()
	frames = watchDialogClosing(page)
	await confirm.getByRole('button', { name: 'Keep Topic' }).click()
	expect(await frames).toHaveLength(1)
})

test('a structure draft stays open when another tab changes the Topics', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { topics })
	await openColumn(page)
	await organize(page)
	const dialog = page.locator('[data-structure-dialog]')
	await dialog.getByRole('button', { name: 'New Topic' }).click()
	await dialog
		.getByRole('textbox', { name: 'New Topic name' })
		.fill('New reads')
	await page.keyboard.press('Enter')
	const changed = await page.evaluate(
		async () => (await fetch('/api/topics/writing', { method: 'DELETE' })).ok,
	)
	expect(changed).toBe(true)
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog.getByRole('alert')).toContainText(
		'Your Topics changed while you were editing.',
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
		dialog.getByRole('heading', { name: 'Organize Subscriptions' }),
	).toBeVisible()
	await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

	await dialog.getByRole('button', { name: 'New Topic' }).click()
	await dialog
		.getByRole('textbox', { name: 'New Topic name' })
		.fill('Later reads')
	await page.keyboard.press('Enter')
	await expect(
		dialog.locator('[data-structure-row="Later reads"]'),
	).toContainText('New')
	await expect(dialog.getByText('1 unsaved change')).toBeVisible()

	await dialog.getByRole('button', { name: 'Cancel' }).click()
	const discard = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
	await discard.getByRole('button', { name: 'Keep editing' }).click()
	await expect(
		dialog.locator('[data-structure-row="Later reads"]'),
	).toBeVisible()

	await dialog
		.getByRole('button', { name: 'Topic actions for Writing' })
		.click()
	await page.getByRole('menuitem', { name: 'Delete' }).click()
	await expect(dialog.locator('[data-deleted-topic="Writing"]')).toBeVisible()
	await expect(
		dialog.locator('[data-structure-row="Increment"]'),
	).toContainText('Moved')
	await dialog.getByRole('button', { name: 'Save' }).click()
	const confirm = page.getByRole('dialog', { name: 'Delete 1 Topic?' })
	await expect(confirm).toContainText('Saving deletes “Writing”.')
	expect(fixture.topicRequests).toEqual([])
	await confirm.getByRole('button', { name: 'Delete and save' }).click()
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
		column(page).getByRole('button', { name: 'Expand Engineering' }),
	).toBeVisible()
	await page.keyboard.press('x')
	await expect(
		column(page).getByRole('button', { name: 'Collapse Engineering' }),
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
	await column(page).getByRole('button', { name: 'Sort sources' }).click()
	await expect(
		page
			.getByRole('menuitem', { name: /Organize Subscriptions…/ })
			.locator('kbd'),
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
			.getByRole('button', { name: 'Topic actions for Engineering' })
			.click()
		await page.getByRole('menuitem', { name: 'Move to…' }).click()
		await expect(
			page.getByRole('menuitemradio', { name: 'Top level', exact: true }),
		).toBeInViewport({ ratio: 1 })
		await page.screenshot({ path: info.outputPath('topic-menu.png') })
		await page.keyboard.press('Escape')
		await page.keyboard.press('Escape')
		const filters = await openFilters(page)
		await filters.getByRole('switch', { name: 'Show Topics' }).click()
		await page.screenshot({ path: info.outputPath('show-topics-off.png') })
		await filters.getByRole('button', { name: 'Close filters' }).click()
		await expect(
			filters.getByRole('switch', { name: 'Show Topics' }),
		).toBeHidden()
		await page.screenshot({ path: info.outputPath('flat-list.png') })
		await organize(page)
		const dialog = page.locator('[data-structure-dialog]')
		await dialog
			.getByRole('button', { name: 'Topic actions for Writing' })
			.click()
		await page.getByRole('menuitem', { name: 'Delete' }).click()
		const save = dialog.getByRole('button', { name: 'Save', exact: true })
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
