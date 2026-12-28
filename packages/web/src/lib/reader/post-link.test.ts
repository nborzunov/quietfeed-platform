import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { createPostLinks } from './post-link.ts'

const post = { title: 'Calm feeds', link: 'https://a.example/calm' }

function setup(device: {
	writeText?: (text: string) => Promise<void>
	share?: (data: ShareData) => Promise<void>
	canShare?: (data: ShareData) => boolean
}) {
	const shown: string[] = []
	const links = createPostLinks({
		device: () => device,
		toasts: {
			success: (message) => shown.push(`success ${message}`),
			error: (message) => shown.push(`error ${message}`),
		},
	})
	return { links, shown }
}

test('Copy link puts the original link on the clipboard and says so', async () => {
	const copied: string[] = []
	const { links, shown } = setup({
		writeText: async (text) => void copied.push(text),
	})
	await links.copy(post.link)
	assert.deepEqual(copied, ['https://a.example/calm'])
	assert.deepEqual(shown, [`success ${m.linkCopied}`])
})

test('a refused or missing clipboard is an error toast, never "Link copied"', async () => {
	const refused = setup({ writeText: () => Promise.reject(new Error('no')) })
	await refused.links.copy(post.link)
	const missing = setup({})
	await missing.links.copy(post.link)
	assert.deepEqual(refused.shown, [`error ${m.linkNotCopied}`])
	assert.deepEqual(missing.shown, [`error ${m.linkNotCopied}`])
})

test('Share is offered only where the device can share this Post', () => {
	const share = async () => {}
	const offered = (device: Parameters<typeof setup>[0], link = post.link) =>
		setup(device).links.canShare({ ...post, link })
	assert.equal(offered({ share, canShare: () => true }), true)
	assert.equal(offered({ share, canShare: () => false }), false)
	assert.equal(offered({ share }), false)
	assert.equal(offered({}), false)
	assert.equal(offered({ share, canShare: () => true }, 'not a link'), false)
})

test('Share hands over the title and the link; closing the sheet is no error', async () => {
	const shared: ShareData[] = []
	const sheet = setup({ share: async (data) => void shared.push(data) })
	await sheet.links.share(post)
	assert.deepEqual(shared, [
		{ title: 'Calm feeds', url: 'https://a.example/calm' },
	])
	const closed = setup({
		share: () => Promise.reject(new DOMException('closed', 'AbortError')),
	})
	await closed.links.share(post)
	const failed = setup({ share: () => Promise.reject(new Error('broken')) })
	await failed.links.share(post)
	assert.deepEqual(
		[sheet.shown, closed.shown, failed.shown],
		[[], [], [`error ${m.linkNotShared}`]],
	)
})
