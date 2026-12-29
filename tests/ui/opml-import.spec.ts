import { expect, test, type Page } from './test'
import { watchDialogClosing } from './closing'
import { readerFixture } from './fixtures'
import { connectLiveEvents } from './live-events'
import { m } from '../copy'
import type { ImportRun } from '../../packages/web/src/lib/api.ts'

/** Importing Subscriptions from a file: another reader's OPML, or YouTube's list (Settings → Data). */

const opml = {
	name: 'feeds.opml',
	mimeType: 'text/x-opml',
	buffer: Buffer.from('<opml version="2.0"><body/></opml>'),
}
const summary = { ok: true, feeds: 3, groups: 1, alreadySubscribed: 1 }
const entries: ImportRun['entries'] = [
	{ link: 'https://craft.example/feed', title: 'Craft weekly' },
	{ link: 'https://down.example/feed', title: 'A site that is down' },
	{ link: 'https://known.example/feed' },
]
const running: ImportRun = {
	id: 'r1',
	startedAt: '2026-11-19T09:00:00.000Z',
	total: 3,
	done: 0,
	subscribed: 0,
	alreadySubscribed: 0,
	failed: 0,
	entries,
}
const finished: ImportRun = {
	...running,
	finishedAt: '2026-11-19T09:01:00.000Z',
	done: 3,
	subscribed: 1,
	alreadySubscribed: 1,
	failed: 1,
	entries: [
		{ ...entries[0]!, outcome: 'subscribed' },
		{ ...entries[1]!, outcome: 'failed', error: 'source-unavailable' },
		{ ...entries[2]!, outcome: 'alreadySubscribed' },
	],
}

/** Settings → Data, with an import API whose latest run the spec sets. */
async function openData(page: Page) {
	const fixture = await readerFixture(page)
	const live = await connectLiveEvents(page, fixture)
	const api = { run: null as ImportRun | null, started: 0, retried: 0 }
	await page.route('**/api/import', (route) => {
		if (route.request().method() === 'GET')
			return route.fulfill({ json: { ok: true, run: api.run } })
		api.started++
		api.run = running
		return route.fulfill({ json: { ok: true, run: running } })
	})
	await page.route('**/api/import/preview', (route) =>
		route.fulfill({ json: summary }),
	)
	await page.route('**/api/import/retry', (route) => {
		api.retried++
		api.run = { ...running, done: 2, subscribed: 1, alreadySubscribed: 1 }
		return route.fulfill({ json: { ok: true, run: api.run } })
	})
	await page.goto('/settings?tab=data')
	await page.getByRole('button', { name: m.imports.action }).click()
	const dialog = page.getByRole('dialog')
	await expect(dialog).toBeVisible()
	const pick = () => dialog.getByLabel(m.imports.chooseFile).setInputFiles(opml)
	const progress = (
		state: 'running' | 'finished',
		{ total, done, subscribed, alreadySubscribed, failed }: ImportRun,
	) =>
		live.push('import.progress', {
			userId: fixture.server.user.id,
			runId: 'r1',
			state,
			total,
			done,
			subscribed,
			alreadySubscribed,
			failed,
		})
	return { api, dialog, pick, progress }
}

test(
	'a file is summed up, confirmed, and ends in a report that can be tried again',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { api, dialog, pick, progress } = await openData(page)
		await pick()
		await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()
		await expect(dialog.getByText(m.imports.summaryFollowed(1))).toBeVisible()
		expect(api.started).toBe(0)
		await page.screenshot({ path: info.outputPath('import-summary.png') })
		await dialog.getByRole('button', { name: m.imports.confirm(3) }).click()

		await expect(dialog.getByText(m.imports.running(0, 3))).toBeVisible()
		progress('running', { ...running, done: 2, subscribed: 2 })
		await expect(dialog.getByText(m.imports.running(2, 3))).toBeVisible()
		await page.screenshot({ path: info.outputPath('import-running.png') })
		api.run = finished
		progress('finished', finished)
		await expect(
			dialog.getByRole('heading', { name: m.imports.finishedTitle }),
		).toBeVisible()
		await expect(
			dialog.getByRole('heading', { name: m.imports.outcomes.failed(1) }),
		).toBeVisible()
		await expect(dialog.getByText(m.errors.sourceUnavailable)).toBeVisible()
		await expect(dialog.getByText('known.example/feed')).toBeVisible()
		await page.screenshot({ path: info.outputPath('import-report.png') })

		await dialog.getByRole('button', { name: m.imports.retry }).click()
		await expect(dialog.getByText(m.imports.running(2, 3))).toBeVisible()
		expect(api.retried).toBe(1)
	},
)

test('an import that finishes after its dialog closed shows a toast', async ({
	page,
}) => {
	const { api, dialog, pick, progress } = await openData(page)
	await pick()
	await dialog.getByRole('button', { name: m.imports.confirm(3) }).click()
	await expect(dialog.getByText(m.imports.running(0, 3))).toBeVisible()
	const closing = watchDialogClosing(page)
	await page.keyboard.press('Escape')
	expect(await closing).toHaveLength(1)
	api.run = finished
	progress('finished', finished)
	await expect(
		page
			.getByRole('region', { name: m.toast.region })
			.getByText(m.toast.imported(finished)),
	).toBeVisible()
})

/** Leaves Settings while a dialog covers the page, as the browser's buttons can. */
const leave = (page: Page) =>
	page.evaluate(() =>
		document.querySelector<HTMLAnchorElement>('main a[href="/"]')!.click(),
	)

test('leaving during an import leaves it running; its end is a toast, and the dialog stays closed', async ({
	page,
}) => {
	const { api, dialog, pick, progress } = await openData(page)
	await pick()
	await dialog.getByRole('button', { name: m.imports.confirm(3) }).click()
	await expect(dialog.getByText(m.imports.running(0, 3))).toBeVisible()
	await leave(page)
	await expect(page).toHaveURL(/\/$/)
	api.run = finished
	progress('finished', finished)
	await expect(
		page
			.getByRole('region', { name: m.toast.region })
			.getByText(m.toast.imported(finished)),
	).toBeVisible()
	await page.goBack()
	await expect(
		page.getByRole('button', { name: m.imports.action }),
	).toBeVisible()
	await expect(dialog).toHaveCount(0)
})

test('leaving with a file picked asks first', async ({ page }) => {
	const { dialog, pick } = await openData(page)
	await pick()
	await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()
	await leave(page)
	const question = page.getByRole('dialog', { name: m.saveBar.leaveTitle })
	await question.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()
	await expect(page).toHaveURL(/tab=data/)
})

test('closing with a file picked asks first, and a refused file says why', async ({
	page,
}) => {
	const { api, dialog, pick } = await openData(page)
	await pick()
	await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()
	await page.keyboard.press('Escape')
	const question = page.getByRole('dialog', { name: m.saveBar.leaveTitle })
	await question.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(question).toHaveCount(0)
	await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()

	await page.route('**/api/import/preview', (route) =>
		route.fulfill({ status: 400, json: { error: 'invalid-import-file' } }),
	)
	await pick()
	await expect(dialog.getByRole('alert')).toHaveText(m.errors.invalidImportFile)
	await page.keyboard.press('Escape')
	await expect(page.getByRole('dialog')).toHaveCount(0)
	expect(api.started).toBe(0)
})

test(
	'YouTube’s list can be picked, and the dialog says where it is',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { dialog } = await openData(page)
		await expect(dialog.getByText(m.imports.youtubeDescription)).toBeVisible()
		await page.screenshot({ path: info.outputPath('import-pick.png') })
		const text = `Channel Id,Channel Url,Channel Title\r\n`
		const sent = page.waitForRequest('**/api/import/preview')
		const input = dialog.getByLabel(m.imports.chooseFile)
		await expect(input).toHaveAttribute('accept', /\.csv/)
		await input.setInputFiles({
			name: 'subscriptions.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from(text),
		})
		expect((await sent).postDataJSON()).toEqual({ file: text })
		await expect(dialog.getByText(m.imports.summary(3, 1))).toBeVisible()
	},
)
