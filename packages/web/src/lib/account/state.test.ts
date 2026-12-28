import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { get } from 'svelte/store'
import { ApiError, downloadAccountExport } from '../api.ts'
import { confirmsEmail, createAccountState } from './state.ts'

const email = 'reader@example.com'

function setup(
	options: {
		failDownload?: boolean
		failErase?: boolean
		links?: () => string[]
	} = {},
) {
	const saved: string[] = []
	const erased: string[] = []
	let deleted = 0
	const account = createAccountState({
		email,
		save: (_blob, filename) => saved.push(filename),
		onDeleted: async () => {
			deleted += 1
		},
		download: async (kind) => {
			if (options.failDownload) throw new ApiError(401, 'signed-out')
			return { blob: new Blob([kind]), filename: `${kind}.file` }
		},
		linksIn: async () => options.links?.() ?? [],
		erase: async (confirmation) => {
			erased.push(confirmation)
			if (options.failErase) throw new ApiError(500, 'internal')
			return { ok: true }
		},
	})
	return { account, saved, erased, deleted: () => deleted }
}

test('confirmation matches the email ignoring case and surrounding space', () => {
	assert.equal(confirmsEmail('  Reader@Example.com ', email), true)
	assert.equal(confirmsEmail('reader@example.co', email), false)
	assert.equal(confirmsEmail('', email), false)
	// Nothing typed never confirms, even when the email isn't known yet.
	assert.equal(confirmsEmail('', ''), false)
	assert.equal(confirmsEmail('  ', ''), false)
})

test('downloads save the server file and report failures inline', async () => {
	const ok = setup()
	await ok.account.download('subscriptions')
	await ok.account.download('all')
	assert.deepEqual(ok.saved, ['subscriptions.file', 'all.file'])
	assert.equal(get(ok.account).downloading, undefined)

	const failing = setup({ failDownload: true })
	await failing.account.download('all')
	assert.deepEqual(failing.saved, [])
	assert.equal(get(failing.account).exportMessage, m.errors.sessionEnded)
	assert.equal(get(failing.account).downloading, undefined)
})

test('the subscriptions export names the Sources saved as links, until the next one', async () => {
	let links = ['Telegram News', 'Ninja']
	const { account, saved } = setup({ links: () => links })
	assert.deepEqual(get(account).exportedAsLinks, [])
	await account.download('subscriptions')
	assert.deepEqual(saved, ['subscriptions.file'])
	assert.deepEqual(get(account).exportedAsLinks, ['Telegram News', 'Ninja'])
	// The other export holds everything, and says nothing about feeds.
	await account.download('all')
	assert.deepEqual(get(account).exportedAsLinks, ['Telegram News', 'Ninja'])
	links = []
	await account.download('subscriptions')
	assert.deepEqual(get(account).exportedAsLinks, [])
})

test('delete requires the typed email before calling the API', async () => {
	const { account, erased, deleted } = setup()
	account.setDeleteOpen(true)
	account.setConfirmation('someone@else.com')
	await account.confirmDelete()
	assert.deepEqual(erased, [])
	account.setConfirmation('READER@example.com')
	await account.confirmDelete()
	assert.deepEqual(erased, ['READER@example.com'])
	assert.equal(deleted(), 1)
})

test('a failed delete keeps the dialog open with the error and allows retry', async () => {
	const { account, deleted } = setup({ failErase: true })
	account.setDeleteOpen(true)
	account.setConfirmation(email)
	await account.confirmDelete()
	const state = get(account)
	assert.equal(state.deleteOpen, true)
	assert.equal(state.deleting, false)
	assert.equal(state.deleteMessage, m.errors.server)
	assert.equal(deleted(), 0)
})

test('closing keeps the typed confirmation for the close animation; opening again starts empty', () => {
	const { account } = setup()
	account.setDeleteOpen(true)
	account.setConfirmation(email)
	account.setDeleteOpen(false)
	assert.equal(get(account).deleteOpen, false)
	assert.equal(get(account).confirmation, email)
	account.setDeleteOpen(true)
	assert.equal(get(account).confirmation, '')
})

test('export failures follow the shared API error policy', async () => {
	const respond = (status: number, body: unknown) => async () =>
		new Response(JSON.stringify(body), { status })
	await assert.rejects(
		downloadAccountExport('all', respond(500, { message: 'x'.repeat(400) })),
		(error: ApiError) =>
			error.kind === 'unreachable' && !error.message.includes('xxxx'),
	)
	await assert.rejects(
		downloadAccountExport(
			'all',
			respond(401, { error: 'signed-out', message: 'Sign in required' }),
		),
		(error: ApiError) => error.message === m.errors.sessionEnded,
	)
	await assert.rejects(
		downloadAccountExport(
			'all',
			respond(429, { error: 'rate-limited', message: 'Too many' }),
		),
		(error: ApiError) => error.kind === 'rate-limited',
	)
})

test('exports use the server-provided file name', async () => {
	const file = await downloadAccountExport(
		'subscriptions',
		async () =>
			new Response('<opml/>', {
				headers: {
					'content-disposition':
						'attachment; filename="media-crawler-subscriptions-2026-11-23.opml"',
				},
			}),
	)
	assert.equal(file.filename, 'media-crawler-subscriptions-2026-11-23.opml')
})
