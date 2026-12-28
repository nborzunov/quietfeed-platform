import { routeKey } from './href.ts'
import { createFilters } from './filters.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { get } from 'svelte/store'
import { ApiError, type FeedItem, type PreviewFeed } from '../api.ts'
import { createReaderState } from './state.ts'

function deferred<T>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((done) => {
		resolve = done
	})
	return { promise, resolve }
}
const preview: PreviewFeed = {
	rssLink: 'https://example.com/feed',
	kind: 'posts',
	posts: [],
}
const account = {
	id: 'user',
	email: 'reader@example.com',
	searchEnabled: false,
	searchText: true,
}
function harness(
	overrides: Partial<Parameters<typeof createReaderState>[1]> = {},
) {
	const context = {
		account,
		kind: 'all' as const,
		source: '',
		post: '',
		feeds: [],
	}
	const visited: string[] = []
	const reader = createReaderState(() => context, {
		navigate: async (href) => {
			visited.push(href)
		},
		reload: async () => {},
		preview: async () => preview,
		subscribe: async (_user, rssLink) => ({ rssLink }),
		...overrides,
	})
	reader.setAddOpen(true)
	reader.setAddLink(preview.rssLink)
	return { reader, visited }
}

test('closing and reopening discards a pending preview result', async () => {
	const pending = deferred<PreviewFeed>()
	const { reader } = harness({ preview: () => pending.promise })
	const work = reader.previewSource()
	reader.setAddOpen(false)
	reader.setAddOpen(true)
	reader.setAddLink('https://other.example/feed')
	pending.resolve(preview)
	await work
	assert.equal(get(reader).add.link, 'https://other.example/feed')
	assert.equal(get(reader).add.preview, null)
	assert.equal(get(reader).add.action, null)
})

test('a manual refresh looks for new Posts once the page data is fresh, and not after a failure', async () => {
	const steps: string[] = []
	let fails = false
	const { reader } = harness({
		refreshFeed: async () => {
			steps.push('refresh')
			if (fails) throw new ApiError(502)
		},
		reload: async () => {
			steps.push('reload')
		},
		onRefreshed: () => {
			steps.push('look')
		},
	})
	await reader.refresh()
	assert.deepEqual(steps, ['refresh', 'reload', 'look'])
	steps.length = 0
	fails = true
	await reader.refresh()
	assert.deepEqual(steps, ['refresh', 'reload'])
})

test('closing during a preview for submission prevents stale subscription effects', async () => {
	const pending = deferred<PreviewFeed>()
	let subscribed = false
	const { reader, visited } = harness({
		preview: () => pending.promise,
		subscribe: async (_user, rssLink) => {
			subscribed = true
			return { rssLink }
		},
	})
	const work = reader.previewSource()
	reader.setAddOpen(false)
	pending.resolve(preview)
	await work
	assert.equal(subscribed, false)
	assert.deepEqual(visited, [])
})

test('failed subscription can be retried with the valid preview', async () => {
	let failed = false
	const { reader, visited } = harness({
		subscribe: async (_user, rssLink) => {
			if (!failed) {
				failed = true
				throw new ApiError(422, 'source-unavailable')
			}
			return { rssLink }
		},
	})
	await reader.previewSource()
	await reader.subscribeToSource()
	assert.equal(get(reader).add.message, m.errors.sourceUnavailable)
	assert.equal(get(reader).add.action, null)
	await reader.subscribeToSource()
	assert.equal(get(reader).add.open, false)
	assert.equal(visited.length, 1)
	assert.equal(
		new URL(visited[0], 'https://reader.example').searchParams.get('source'),
		routeKey(preview.rssLink),
	)
})

test('changing Kind keeps only a compatible Source and Post selection', async () => {
	const context = {
		account,
		kind: 'all' as const,
		source: 'https://video.example/feed',
		post: 'post',
		feeds: [
			{
				rssLink: 'https://video.example/feed',
				kind: 'video' as const,
				postCount: 1,
				unreadCount: 1,
				notify: false,
				notifyEmail: false,
				notifyPush: false,
			},
		],
	}
	const visited: string[] = []
	const reader = createReaderState(() => context, {
		navigate: async (href) => {
			visited.push(href)
		},
		reload: async () => {},
	})
	await reader.selectKind('video')
	let next = new URL(visited[0], 'https://reader.example')
	assert.equal(next.searchParams.get('source'), routeKey(context.source))
	assert.equal(next.searchParams.get('post'), context.post)
	await reader.selectKind('posts')
	next = new URL(visited[1], 'https://reader.example')
	assert.equal(next.searchParams.get('source'), null)
	assert.equal(next.searchParams.get('post'), null)
})

test('artwork from an older Source cannot replace the current Source artwork', async () => {
	const old = deferred<string | undefined>()
	const { reader } = harness({
		fetchArtwork: async (source) =>
			source === 'old' ? old.promise : 'https://images.example/new.jpg',
	})
	const posts = [{ imageUrl: undefined }] as FeedItem[]
	const first = reader.loadArtwork('old', 'podcast', posts)
	await reader.loadArtwork('new', 'podcast', posts)
	old.resolve('https://images.example/old.jpg')
	await first
	assert.equal(get(reader).artwork, 'https://images.example/new.jpg')
	await reader.loadArtwork('article', 'posts', posts)
	assert.equal(get(reader).artwork, undefined)
})

test('disposing reader suppresses pending workflow navigation', async () => {
	const pending = deferred<PreviewFeed>()
	const { reader, visited } = harness({ preview: () => pending.promise })
	const work = reader.previewSource()
	reader.dispose()
	pending.resolve(preview)
	await work
	assert.deepEqual(visited, [])
})

test('browser preferences survive reopening per user and view, while search stays in the view', () => {
	const values = new Map<string, string>()
	const storage = {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => {
			values.set(key, value)
		},
	}
	const filters = createFilters(storage)
	filters.open('ada', 'sources')
	filters.set({
		kind: 'video',
		unread: true,
		sort: 'unread',
		search: 'temporary',
	})
	const reopened = createFilters(storage)
	reopened.open('ada', 'sources')
	assert.equal(get(reopened).kind, 'video')
	assert.equal(get(reopened).unread, true)
	assert.equal(get(reopened).search, '')
	reopened.open('grace', 'sources')
	assert.equal(get(reopened).kind, 'all')
	// Collections page by publication time until the reader picks another order.
	reopened.open('ada', 'later')
	assert.equal(get(reopened).sort, 'publication')
	reopened.open('ada', 'favorite')
	assert.equal(get(reopened).sort, 'publication')
})
test('restoring Source Kind retains an open personal collection and Post', async () => {
	const visited: string[] = []
	const reader = createReaderState(
		() => ({ account, kind: 'all', source: 'later', post: 'saved', feeds: [] }),
		{
			navigate: async (href) => {
				visited.push(href)
			},
			reload: async () => {},
		},
	)
	await reader.selectKind('video')
	const url = new URL(visited[0], 'https://reader.example')
	assert.equal(url.searchParams.get('source'), 'later')
	assert.equal(url.searchParams.get('post'), 'saved')
	reader.dispose()
})

test('subscription wizard requires a preview and editing clears it before another save', async () => {
	let calls = 0
	const { reader } = harness({
		subscribe: async (_user, rssLink) => {
			calls++
			return { rssLink }
		},
	})
	await reader.subscribeToSource()
	assert.equal(calls, 0)
	await reader.previewSource()
	assert.ok(get(reader).add.preview)
	reader.setAddLink(preview.rssLink)
	assert.equal(get(reader).add.preview, null)
	assert.equal(get(reader).add.link, preview.rssLink)
	await reader.subscribeToSource()
	assert.equal(calls, 0)
	await reader.previewSource()
	await reader.subscribeToSource()
	assert.equal(calls, 1)
	reader.dispose()
})

test('changing Notify saves the choice and reloads the feeds; failures surface', async () => {
	const saved: unknown[] = []
	let reloads = 0
	const { reader } = harness({
		reload: async () => {
			reloads += 1
		},
		updateNotify: async (change) => {
			saved.push(change)
			return { push: false, ...change, notify: true, email: true }
		},
	})
	await reader.changeNotify('https://example.com/feed', { notify: true })
	assert.deepEqual(saved, [
		{ rssLink: 'https://example.com/feed', notify: true },
	])
	assert.equal(reloads, 1)

	const failing = harness({
		updateNotify: async () => {
			throw new ApiError(500, 'internal')
		},
	})
	await failing.reader.changeNotify('x', { email: true })
	assert.equal(get(failing.reader).message, m.errors.server)
})

test('an empty link shows the inline link error without calling the API', async () => {
	let previews = 0
	const { reader } = harness({
		preview: async () => {
			previews++
			return preview
		},
	})
	reader.setAddLink('   ')
	await reader.previewSource()
	assert.equal(get(reader).add.message, m.errors.invalidLink)
	assert.equal(get(reader).add.action, null)
	assert.equal(previews, 0)
})

test('closing Add a subscription with a link typed asks first; without one it just closes', () => {
	const { reader } = harness()
	reader.requestCloseAdd()
	assert.equal(get(reader).add.open, true)
	assert.equal(get(reader).add.discarding, true)
	reader.keepAdding()
	assert.equal(get(reader).add.discarding, false)
	assert.equal(get(reader).add.link, preview.rssLink)
	reader.requestCloseAdd()
	reader.discardAdd()
	assert.equal(get(reader).add.open, false)
	reader.setAddOpen(true)
	assert.equal(get(reader).add.link, '')
	reader.setAddLink('   ')
	reader.requestCloseAdd()
	assert.equal(get(reader).add.open, false)
})

test('a pasted link is cleaned and checked at once, without taking the field away', async () => {
	const asked: string[] = []
	const { reader } = harness({
		preview: async (_user, link) => {
			asked.push(link)
			return preview
		},
	})
	await reader.pasteAddLink(`(${preview.rssLink}).`)
	assert.deepEqual(asked, [preview.rssLink])
	assert.equal(get(reader).add.link, preview.rssLink)
	assert.deepEqual(get(reader).add.preview, preview)
	assert.equal(get(reader).add.automatic, true)
})

test('a failed check of a pasted link stays quiet until the reader asks', async () => {
	let calls = 0
	const { reader } = harness({
		preview: async () => {
			calls++
			throw new ApiError(422, 'not-a-feed')
		},
	})
	await reader.pasteAddLink('https://example.com/wrong')
	assert.equal(get(reader).add.link, 'https://example.com/wrong')
	assert.equal(get(reader).add.automatic, true)
	assert.notEqual(get(reader).add.message, '')
	reader.setAddLink('https://example.com/wron')
	assert.equal(get(reader).add.message, '')
	assert.equal(calls, 1, 'editing checks nothing')
	await reader.previewSource()
	assert.equal(get(reader).add.automatic, false)
	assert.notEqual(get(reader).add.message, '')
})

test('editing during a check of a pasted link drops its answer', async () => {
	const pending = deferred<PreviewFeed>()
	const { reader } = harness({ preview: () => pending.promise })
	const work = reader.pasteAddLink(preview.rssLink)
	reader.setAddLink('https://example.com/other')
	pending.resolve(preview)
	await work
	assert.equal(get(reader).add.preview, null)
	assert.equal(get(reader).add.action, null)
	assert.equal(get(reader).add.link, 'https://example.com/other')
})

test('pasting something that is no link asks nothing and says nothing', async () => {
	let calls = 0
	const { reader } = harness({
		preview: async () => {
			calls++
			return preview
		},
	})
	await reader.pasteAddLink('example')
	assert.equal(calls, 0)
	assert.equal(get(reader).add.link, 'example')
	assert.equal(get(reader).add.message, '')
})

test('a typed link is cleaned when the reader asks for it', async () => {
	const { reader } = harness()
	reader.setAddLink(`${preview.rssLink}.`)
	assert.equal(get(reader).add.link, `${preview.rssLink}.`)
	await reader.previewSource()
	assert.equal(get(reader).add.link, preview.rssLink)
})

test('a suggested Source opens already checked and closes without asking', async () => {
	const { reader } = harness()
	reader.setAddOpen(false)
	await reader.addSuggested(preview.rssLink)
	assert.equal(get(reader).add.open, true)
	assert.deepEqual(get(reader).add.preview, preview)
	reader.requestCloseAdd()
	assert.equal(get(reader).add.open, false)
	assert.equal(get(reader).add.discarding, false)
})

test('a failed subscribe after a pasted link is a real error', async () => {
	const { reader } = harness({
		subscribe: async () => {
			throw new ApiError(500, 'internal')
		},
	})
	await reader.pasteAddLink(preview.rssLink)
	await reader.subscribeToSource()
	assert.equal(get(reader).add.message, m.errors.server)
	assert.equal(get(reader).add.automatic, false)
})

test('asking during an automatic check makes its failure a real error', async () => {
	const pending = deferred<void>()
	const { reader } = harness({
		preview: async () => {
			await pending.promise
			throw new ApiError(500, 'internal')
		},
	})
	const work = reader.pasteAddLink(preview.rssLink)
	await reader.previewSource()
	pending.resolve()
	await work
	assert.equal(get(reader).add.message, m.errors.server)
	assert.equal(get(reader).add.automatic, false)
})

test('a link that really ends in punctuation is tried as typed when the cleaned one fails', async () => {
	const typed = 'https://example.com/tags/yahoo!'
	const asked: string[] = []
	const { reader } = harness({
		preview: async (_user, link) => {
			asked.push(link)
			if (link !== typed) throw new ApiError(422, 'not-a-feed')
			return preview
		},
	})
	reader.setAddLink(typed)
	await reader.previewSource()
	assert.deepEqual(asked, ['https://example.com/tags/yahoo', typed])
	assert.equal(get(reader).add.link, typed)
	assert.deepEqual(get(reader).add.preview, preview)
})

test('closing waits for a subscribe that is being saved', async () => {
	const pending = deferred<{ rssLink: string }>()
	const { reader } = harness({ subscribe: () => pending.promise })
	await reader.addSuggested(preview.rssLink)
	const work = reader.subscribeToSource()
	reader.requestCloseAdd()
	assert.equal(get(reader).add.open, true)
	assert.equal(get(reader).add.discarding, false)
	pending.resolve({ rssLink: preview.rssLink })
	await work
	assert.equal(get(reader).add.open, false)
})

/** A preview that finds only `works`; every other link answers `code`. */
function onlyFinds(works: string, code = 'source-removed') {
	const asked: string[] = []
	return {
		asked,
		preview: async (_user: string, link: string) => {
			asked.push(link)
			if (link !== works) throw new ApiError(422, code)
			return preview
		},
	}
}

test('a pasted link that really ends in punctuation is found too', async () => {
	const pasted = 'https://example.com/tags/yahoo!'
	const { asked, preview } = onlyFinds(pasted)
	const { reader } = harness({ preview })
	await reader.pasteAddLink(pasted)
	assert.deepEqual(asked, ['https://example.com/tags/yahoo', pasted])
	assert.equal(get(reader).add.link, pasted)
	assert.ok(get(reader).add.preview)
})

test('a pasted link with words after it is found', async () => {
	const link = 'https://example.com/feed.xml'
	const { reader } = harness(onlyFinds(link))
	await reader.pasteAddLink(`${link} - great blog, subscribe!`)
	assert.equal(get(reader).add.link, link)
	assert.ok(get(reader).add.preview)
})

test('when no reading of a link works, the first answer and the clean link stay', async () => {
	const codes = ['not-a-feed', 'source-removed']
	const { reader } = harness({
		preview: async () => {
			throw new ApiError(422, codes.shift()!)
		},
	})
	reader.setAddLink('https://example.com/feed.xml.')
	await reader.previewSource()
	assert.equal(codes.length, 0)
	assert.equal(get(reader).add.message, m.errors.notAFeed)
	assert.equal(get(reader).add.link, 'https://example.com/feed.xml')
})

test('a Source that is down for a moment is not asked for another way', async () => {
	const { asked, preview } = onlyFinds('nothing', 'source-unavailable')
	const { reader } = harness({ preview })
	reader.setAddLink('https://example.com/feed.xml.')
	await reader.previewSource()
	assert.deepEqual(asked, ['https://example.com/feed.xml'])
	assert.equal(get(reader).add.message, m.errors.sourceUnavailable)
})

test('a save that hangs ends in an error and the dialog can be closed', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const { reader } = harness({ subscribe: () => new Promise(() => {}) })
	await reader.addSuggested(preview.rssLink)
	const work = reader.subscribeToSource()
	t.mock.timers.tick(30_000)
	await work
	assert.notEqual(get(reader).add.message, '')
	assert.equal(get(reader).add.action, null)
	reader.requestCloseAdd()
	assert.equal(get(reader).add.open, false)
})

test('subscribing leaves the link that was found as it is', async () => {
	const link = 'https://example.com/tags/yahoo!'
	const { reader } = harness({
		...onlyFinds(link),
		subscribe: async () => {
			throw new ApiError(500, 'internal')
		},
	})
	await reader.pasteAddLink(link)
	await reader.subscribeToSource()
	assert.equal(get(reader).add.link, link)
})

const choices = [
	{ title: 'All posts', link: 'https://blog.example/feed' },
	{ title: 'Comments', link: 'https://blog.example/comments/feed' },
]

test('a page with several feeds asks which one, and subscribes to the one picked', async () => {
	const subscribed: string[] = []
	const { reader } = harness({
		preview: async (_user, link) =>
			link === 'https://blog.example'
				? { choices }
				: { ...preview, rssLink: link },
		subscribe: async (_user, rssLink) => {
			subscribed.push(rssLink)
			return { rssLink }
		},
	})
	await reader.pasteAddLink('https://blog.example')
	assert.deepEqual(get(reader).add.choices, choices)
	assert.equal(get(reader).add.preview, null)
	await reader.subscribeToSource()
	assert.deepEqual(subscribed, [], 'nothing is picked yet')

	await reader.chooseFeed(choices[0]!.link)
	await reader.chooseFeed(choices[1]!.link)
	assert.equal(get(reader).add.chosen, choices[1]!.link)
	assert.deepEqual(get(reader).add.choices, choices, 'the others stay')
	assert.equal(get(reader).add.link, 'https://blog.example')
	await reader.subscribeToSource()
	assert.deepEqual(subscribed, [choices[1]!.link])
})

test('only the feed picked last is shown, and editing the link drops the choices', async () => {
	const slow = deferred<PreviewFeed>()
	const { reader } = harness({
		preview: async (_user, link) =>
			link === 'https://blog.example'
				? { choices }
				: link === choices[0]!.link
					? slow.promise
					: { ...preview, rssLink: link },
	})
	await reader.pasteAddLink('https://blog.example')
	const first = reader.chooseFeed(choices[0]!.link)
	await reader.chooseFeed(choices[1]!.link)
	slow.resolve({ ...preview, rssLink: choices[0]!.link })
	await first
	assert.equal(get(reader).add.preview?.rssLink, choices[1]!.link)
	assert.equal(get(reader).add.action, null)
	reader.setAddLink('https://blog.exampl')
	assert.equal(get(reader).add.choices, null)
	assert.equal(get(reader).add.preview, null)
})
