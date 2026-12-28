import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { NotificationItem } from '../api.ts'
import type { RealtimeEvents } from '../realtime/events.ts'
import { routeKey } from '../reader/href.ts'
import { createNotificationFeed } from './feed.ts'
import { moreCount, notificationHref } from './feed-rules.ts'

const source = { rssLink: 'https://increment.com/feed', feedTitle: 'Increment' }
const post = (id: string, readAt: string | null = null): NotificationItem => ({
	notificationId: id,
	type: 'new_post',
	createdAt: `2026-11-19T0${id}:00:00.000Z`,
	readAt,
	post: { postId: `post-${id}`, title: `Post ${id}`, link: 'https://x.test' },
	source,
})
const burst: NotificationItem = {
	notificationId: 'b',
	type: 'new_posts_burst',
	createdAt: '2026-11-19T05:00:00.000Z',
	readAt: null,
	source,
	postCount: 6,
}
const digest: NotificationItem = {
	notificationId: 'd',
	type: 'digest',
	createdAt: '2026-11-19T06:00:00.000Z',
	readAt: null,
	digest: {
		digestId: 'dig 1',
		frequency: 'daily',
		periodStart: '2026-11-18T06:00:00.000Z',
		periodEnd: '2026-11-19T06:00:00.000Z',
		postCount: 7,
		titles: ['A', 'B', 'C'],
	},
}

function fakeRealtime() {
	const handlers = new Map<string, (payload: never) => void>()
	const refetchers = new Set<() => unknown>()
	return {
		on: ((name: string, handler: (payload: never) => void) => {
			handlers.set(name, handler)
			return () => handlers.delete(name)
		}) as never,
		onRefetch: (handler: () => unknown) => {
			refetchers.add(handler)
			return () => refetchers.delete(handler)
		},
		emit<N extends keyof RealtimeEvents>(name: N, payload: RealtimeEvents[N]) {
			;(handlers.get(name) as ((p: unknown) => void) | undefined)?.(payload)
		},
		refetch: () => Promise.all([...refetchers].map((fn) => fn())),
		get listening() {
			return handlers.size + refetchers.size
		},
	}
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('targets: Post, Source filtered to unread, Digest page', () => {
	const key = routeKey(source.rssLink)
	assert.equal(notificationHref(post('1')), `/?source=${key}&post=post-1`)
	assert.equal(notificationHref(burst), `/?source=${key}&unread=1`)
	assert.equal(notificationHref(digest), '/digests/dig%201')
	assert.equal(moreCount(digest), 4)
	assert.equal(moreCount(burst), 0)
})

test('live updates refresh the first page without losing or duplicating older items', async () => {
	const realtime = fakeRealtime()
	let items = [post('3'), post('2')]
	const feed = createNotificationFeed({
		realtime,
		list: async (page) =>
			page?.cursor === 'older'
				? { notifications: [post('2'), post('1')], nextCursor: null }
				: {
						notifications: items,
						nextCursor: 'older',
						unreadCount: items.length,
					},
		count: async () => assert.fail('the first page already includes the count'),
	})
	feed.start()
	assert.equal(get(feed).status, 'loading')
	await flush()
	assert.equal(get(feed).status, 'ready')
	assert.equal(get(feed).unreadCount, 2)

	await feed.loadMore()
	assert.deepEqual(
		get(feed).items.map((i) => i.notificationId),
		['3', '2', '1'],
	)

	items = [post('4'), post('3')]
	realtime.emit('notification.created', {
		userId: 'u',
		notificationId: '4',
		type: 'new_post',
		createdAt: '2026-11-19T04:00:00.000Z',
	})
	await flush()
	assert.deepEqual(
		get(feed).items.map((i) => i.notificationId),
		['4', '3', '2', '1'],
	)

	realtime.emit('unread.changed', {
		userId: 'u',
		kind: 'notifications',
		unreadCount: 9,
	})
	assert.equal(get(feed).unreadCount, 9)

	items = [post('5'), post('4')]
	await realtime.refetch()
	assert.equal(get(feed).items[0].notificationId, '5')

	feed.stop()
	assert.equal(realtime.listening, 0)
	assert.equal(get(feed).status, 'idle')
	assert.equal(get(feed).items.length, 0)
})

test('first load failure shows an error and retry recovers', async () => {
	let fail = true
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => {
			if (fail) throw new Error('down')
			return { notifications: [post('1')], nextCursor: null }
		},
		count: async () => ({ unreadCount: 1 }),
	})
	feed.start()
	await flush()
	assert.equal(get(feed).status, 'error')
	fail = false
	await feed.retry()
	assert.equal(get(feed).status, 'ready')
	feed.stop()
})

test('opening marks one read, takes the server count, and ignores read items', async () => {
	const marked: string[] = []
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => ({
			notifications: [post('2'), post('1', 'x')],
			nextCursor: null,
		}),
		count: async () => ({ unreadCount: 1 }),
		markRead: async (id) => {
			marked.push(id)
			return { notificationId: id, readAt: 'now', unreadCount: 0 }
		},
		now: () => 'now',
	})
	feed.start()
	await flush()
	await feed.open(get(feed).items[1])
	assert.deepEqual(marked, [])
	const pending = feed.open(get(feed).items[0])
	assert.equal(get(feed).items[0].readAt, 'now')
	assert.equal(get(feed).unreadCount, 0)
	await pending
	assert.deepEqual(marked, ['2'])
	feed.stop()
})

test('mark all read is optimistic and rolls back on failure', async () => {
	let fail = true
	let readAt: string | null = null
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => ({
			notifications: [post('2', readAt), post('1', readAt)],
			nextCursor: null,
			unreadCount: readAt ? 0 : 2,
		}),
		markAllRead: async () => {
			if (fail) throw new Error('down')
			readAt = 'server'
			return { marked: 2, unreadCount: 0 }
		},
		now: () => 'now',
	})
	feed.start()
	await flush()
	await feed.markAllRead()
	assert.equal(get(feed).unreadCount, 2)
	assert.equal(get(feed).items[0].readAt, null)
	assert.ok(get(feed).message)
	fail = false
	await feed.markAllRead()
	assert.equal(get(feed).unreadCount, 0)
	assert.ok(get(feed).items.every((i) => i.readAt !== null))
	// Then the first page reloads with the server's state.
	await flush()
	assert.ok(get(feed).items.every((i) => i.readAt === 'server'))
	assert.equal(get(feed).unreadCount, 0)
	feed.stop()
})

test('a failed mark all read keeps Notifications that arrived meanwhile', async () => {
	const realtime = fakeRealtime()
	let notifications = [post('2'), post('1')]
	let rejectMarkAll: (error: Error) => void = () => {}
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({
			notifications,
			nextCursor: null,
			unreadCount: notifications.length,
		}),
		markAllRead: () =>
			new Promise((_resolve, reject) => {
				rejectMarkAll = reject
			}),
		now: () => 'now',
	})
	feed.start()
	await flush()
	const marking = feed.markAllRead()
	notifications = [post('3'), ...notifications]
	realtime.emit('notification.created', {} as never)
	await flush()
	realtime.emit('unread.changed', {
		kind: 'notifications',
		unreadCount: 3,
	} as never)
	rejectMarkAll(new Error('down'))
	await marking
	const view = get(feed)
	assert.deepEqual(
		view.items.map((item) => [item.notificationId, item.readAt]),
		[
			['3', null],
			['2', null],
			['1', null],
		],
	)
	assert.equal(view.unreadCount, 3)
	feed.stop()
})

test('load more appends the next page by cursor and can retry', async () => {
	const cursors: Array<string | undefined> = []
	let fail = false
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async (page) => {
			cursors.push(page?.cursor)
			if (!page?.cursor)
				return { notifications: [post('3'), post('2')], nextCursor: 'c1' }
			if (fail) throw new Error('down')
			return { notifications: [post('1')], nextCursor: null }
		},
		count: async () => ({ unreadCount: 3 }),
	})
	feed.start()
	await flush()
	fail = true
	await feed.loadMore()
	assert.equal(get(feed).loadMoreFailed, true)
	fail = false
	await feed.loadMore()
	assert.deepEqual(cursors, [undefined, 'c1', 'c1'])
	assert.equal(get(feed).items.length, 3)
	assert.equal(get(feed).nextCursor, null)
	await feed.loadMore()
	assert.deepEqual(cursors.length, 3)
	feed.stop()
})

test("opening a Post always asks the server to read its single-Post Notification, never a burst's", async () => {
	const realtime = fakeRealtime()
	const opened: string[] = []
	let serverCount = 1
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({ notifications: [post('1'), burst], nextCursor: null }),
		count: async () => ({ unreadCount: 2 }),
		now: () => 'now',
		markPostRead: async (postId) => {
			opened.push(postId)
			return { marked: postId === 'post-1' ? 1 : 0, unreadCount: serverCount }
		},
	})
	feed.start()
	await flush()

	await feed.openedPost('post-1')
	assert.deepEqual(opened, ['post-1'])
	assert.equal(
		get(feed).items[0].readAt,
		'now',
		'the loaded item reads at once',
	)
	assert.equal(get(feed).items[1].readAt, null, 'the burst stays unread')
	assert.equal(get(feed).unreadCount, 1)

	// Already read, or its Notification is not loaded (an older page): still asked.
	serverCount = 0
	await feed.openedPost('post-1')
	await feed.openedPost('post-on-page-9')
	assert.deepEqual(opened, ['post-1', 'post-1', 'post-on-page-9'])
	assert.equal(get(feed).unreadCount, 0)
	feed.stop()
})

test('a failed open restores the unread state from the server', async () => {
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => ({ notifications: [post('1')], nextCursor: null }),
		count: async () => ({ unreadCount: 1 }),
		markPostRead: async () => {
			throw new Error('down')
		},
	})
	feed.start()
	await flush()
	const opening = feed.openedPost('post-1')
	assert.ok(get(feed).items[0].readAt, 'the item is read optimistically')
	await opening
	await flush()
	assert.equal(get(feed).items[0].readAt, null)
	assert.equal(get(feed).unreadCount, 1)
	feed.stop()
})

test('a count pushed during the first-page request wins over the page count', async () => {
	const realtime = fakeRealtime()
	const page = Promise.withResolvers<{
		notifications: NotificationItem[]
		nextCursor: null
		unreadCount: number
		unreadSequence: number
	}>()
	const feed = createNotificationFeed({ realtime, list: () => page.promise })
	feed.start()
	realtime.emit('unread.changed', {
		userId: 'u',
		kind: 'notifications',
		unreadCount: 4,
		unreadSequence: 8,
	})
	page.resolve({
		notifications: [post('1')],
		nextCursor: null,
		unreadCount: 1,
		unreadSequence: 7,
	})
	await flush()
	assert.equal(get(feed).unreadCount, 4)
	assert.equal(get(feed).status, 'ready')
	feed.stop()
})

test('Mark all read asks first, and only while something is unread', async () => {
	let marked = 0
	let unread = 2
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => ({
			notifications: [post('2'), post('1')],
			nextCursor: null,
		}),
		count: async () => ({ unreadCount: unread }),
		markAllRead: async () => {
			marked++
			unread = 0
			return { marked: 2, unreadCount: 0 }
		},
		now: () => 'now',
	})
	feed.start()
	await flush()
	feed.requestMarkAll()
	assert.equal(get(feed).confirmingMarkAll, true)
	feed.cancelMarkAll()
	assert.equal(get(feed).confirmingMarkAll, false)
	assert.equal(marked, 0)
	feed.requestMarkAll()
	await feed.markAllRead()
	assert.equal(get(feed).confirmingMarkAll, false)
	assert.equal(marked, 1)
	feed.requestMarkAll()
	assert.equal(get(feed).confirmingMarkAll, false)
	feed.stop()
})

/** A promise with its resolve and reject, for answers the test releases. */
function deferred<T>() {
	let resolve: (value: T) => void = () => {}
	let reject: (error: Error) => void = () => {}
	const promise = new Promise<T>((res, rej) => {
		resolve = res
		reject = rej
	})
	return { promise, resolve, reject }
}

test('a failed mark all read keeps the count a poll brought meanwhile', async () => {
	const realtime = fakeRealtime()
	let notifications = [post('2'), post('1')]
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({
			notifications,
			nextCursor: null,
			unreadCount: notifications.length,
		}),
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// Stream down: a poll (not a push) brings a third Notification.
	notifications = [post('3'), ...notifications]
	await realtime.refetch()
	marking.reject(new Error('down'))
	await done
	await flush()
	const view = get(feed)
	assert.equal(view.items.filter((item) => item.readAt === null).length, 3)
	assert.equal(view.unreadCount, 3)
	feed.stop()
})

test('a failed mark all read reloads what a dropped refresh would have shown', async () => {
	const realtime = fakeRealtime()
	let notifications = [post('2'), post('1')]
	let pending: ReturnType<typeof deferred<void>> | null = null
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => {
			if (pending) await pending.promise
			return {
				notifications,
				nextCursor: null,
				unreadCount: notifications.length,
			}
		},
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	// Notification 3 arrives; its refresh is still running when the person confirms.
	notifications = [post('3'), ...notifications]
	pending = deferred<void>()
	realtime.emit('notification.created', {} as never)
	const done = feed.markAllRead()
	const held = pending
	pending = null
	held.resolve()
	marking.reject(new Error('down'))
	await done
	await flush()
	await flush()
	assert.deepEqual(
		get(feed).items.map((item) => item.notificationId),
		['3', '2', '1'],
	)
	feed.stop()
})

test('a failed mark all read never makes unread what the server has read', async () => {
	const realtime = fakeRealtime()
	let notifications = [post('2'), post('1')]
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({
			notifications,
			nextCursor: null,
			unreadCount: notifications.filter((item) => !item.readAt).length,
		}),
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// Notification 2 is read in another tab; a poll brings the server's copy.
	notifications = [post('2', 'server'), post('1')]
	await realtime.refetch()
	marking.reject(new Error('down'))
	await done
	const two = get(feed).items.find((item) => item.notificationId === '2')
	assert.equal(two?.readAt, 'server')
	feed.stop()
})

test('a successful mark all read shows everything read even if a stale poll answered meanwhile', async () => {
	const realtime = fakeRealtime()
	let failList = false
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => {
			if (failList) throw new Error('down')
			return {
				notifications: [post('2'), post('1')],
				nextCursor: null,
				unreadCount: 2,
			}
		},
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// A poll answers with the state from before the server committed.
	await realtime.refetch()
	failList = true
	marking.resolve({ marked: 2, unreadCount: 0 })
	await done
	await flush()
	const view = get(feed)
	assert.equal(view.unreadCount, 0)
	assert.ok(view.items.every((item) => item.readAt !== null))
	feed.stop()
})

test('a Notification that arrives during a successful mark all read shows after the reload', async () => {
	const realtime = fakeRealtime()
	let notifications = [post('1')]
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({
			notifications,
			nextCursor: null,
			unreadCount: notifications.filter((item) => !item.readAt).length,
		}),
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// The server marked everything and counted 0; then Notification 2 arrived.
	realtime.emit('unread.changed', {
		kind: 'notifications',
		unreadCount: 1,
	} as never)
	notifications = [post('2'), post('1', 'server')]
	marking.resolve({ marked: 1, unreadCount: 0 })
	await done
	await flush()
	const view = get(feed)
	assert.equal(view.unreadCount, 1)
	assert.deepEqual(
		view.items.map((item) => [item.notificationId, item.readAt === null]),
		[
			['2', true],
			['1', false],
		],
	)
	feed.stop()
})

test("a successful mark all read takes the server's count over a count pushed before it committed", async () => {
	const realtime = fakeRealtime()
	let failList = false
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => {
			if (failList) throw new Error('down')
			return {
				notifications: [post('3'), post('2'), post('1')],
				nextCursor: null,
				unreadCount: 3,
			}
		},
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// Another tab's change pushes 3, sent before this marking committed.
	realtime.emit('unread.changed', {
		kind: 'notifications',
		unreadCount: 3,
	} as never)
	failList = true
	marking.resolve({ marked: 3, unreadCount: 0 })
	await done
	await flush()
	assert.equal(get(feed).unreadCount, 0)
	feed.stop()
})

test('a successful mark all read without a count keeps a real count, even if the reload fails', async () => {
	let marked = false
	const feed = createNotificationFeed({
		realtime: fakeRealtime(),
		list: async () => {
			if (marked) throw new Error('down')
			return {
				notifications: [post('2'), post('1')],
				nextCursor: null,
				unreadCount: 2,
			}
		},
		markAllRead: async () => {
			marked = true
			// The server marked everything but could not count afterwards.
			return { marked: 2 }
		},
		now: () => 'now',
	})
	feed.start()
	await flush()
	await feed.markAllRead()
	await flush()
	const view = get(feed)
	assert.equal(view.unreadCount, 0)
	assert.ok(view.items.every((item) => item.readAt !== null))
	assert.equal(view.message, '')
	feed.stop()
})

test('a successful mark all read without a count drops an older count pushed while it ran', async () => {
	const realtime = fakeRealtime()
	let marked = false
	const marking = deferred<{ marked: number; unreadCount?: number }>()
	const feed = createNotificationFeed({
		realtime,
		list: async () => {
			if (marked) throw new Error('down')
			return {
				notifications: [post('3'), post('2'), post('1')],
				nextCursor: null,
				unreadCount: 3,
				unreadSequence: 6,
			}
		},
		markAllRead: () => marking.promise,
		now: () => 'now',
	})
	feed.start()
	await flush()
	const done = feed.markAllRead()
	// A count from before the marking committed arrives while it runs.
	realtime.emit('unread.changed', {
		kind: 'notifications',
		unreadCount: 2,
		unreadSequence: 5,
	} as never)
	marked = true
	marking.resolve({ marked: 3 })
	await done
	await flush()
	assert.equal(get(feed).unreadCount, 0)
	feed.stop()
})

/** A started feed whose account has `unreadCount` at `unreadSequence`; its reloads then fail. */
async function feedWithoutReloads(
	unreadCount: number,
	unreadSequence: number,
	overrides: Parameters<typeof createNotificationFeed>[0] = {},
) {
	const realtime = fakeRealtime()
	let loaded = false
	const feed = createNotificationFeed({
		realtime,
		list: async () => {
			if (loaded) throw new Error('down')
			loaded = true
			return {
				notifications: [post('2'), post('1')],
				nextCursor: null,
				unreadCount,
				unreadSequence,
			}
		},
		now: () => 'now',
		...overrides,
	})
	feed.start()
	await flush()
	const push = (unreadCount: number, unreadSequence?: number) =>
		realtime.emit('unread.changed', {
			userId: 'u',
			kind: 'notifications',
			unreadCount,
			unreadSequence,
		})
	return { feed, push, shown: () => get(feed).unreadCount }
}

test('race: a Notification that arrives before the Mark all read answer stays counted', async () => {
	const marking = deferred<{ unreadCount: number; unreadSequence: number }>()
	const { feed, push, shown } = await feedWithoutReloads(2, 5, {
		markAllRead: () => marking.promise,
	})
	const done = feed.markAllRead()
	push(1, 7)
	marking.resolve({ unreadCount: 0, unreadSequence: 6 })
	await done
	await flush()
	assert.equal(shown(), 1)
	feed.stop()
})

test('race: the count of a new Notification that is pushed after Mark all read is ignored', async () => {
	const { feed, push, shown } = await feedWithoutReloads(2, 5, {
		markAllRead: async () => ({ unreadCount: 0, unreadSequence: 7 }),
	})
	await feed.markAllRead()
	push(3, 6)
	assert.equal(shown(), 0)
	feed.stop()
})

test('Mark all read without a count keeps a newer count that arrived meanwhile', async () => {
	const marking = deferred<{ unreadCount?: number }>()
	const { feed, push, shown } = await feedWithoutReloads(2, 5, {
		markAllRead: () => marking.promise,
	})
	const done = feed.markAllRead()
	// The server's own recount, with a Notification created after the marking.
	push(1, 7)
	marking.resolve({})
	await done
	await flush()
	assert.equal(shown(), 1)
	feed.stop()
})

test('an older answer to opening a Notification or a Post does not replace a newer count', async () => {
	const answer = { unreadCount: 1, unreadSequence: 6 }
	const { feed, push, shown } = await feedWithoutReloads(2, 5, {
		markRead: async () => answer,
		markPostRead: async () => answer,
	})
	push(4, 9)
	await feed.open(get(feed).items[0])
	assert.equal(shown(), 4)
	await feed.openedPost('post-1')
	assert.equal(shown(), 4)
	feed.stop()
})

test('an equal number is the same count: it ends the optimistic change and nothing else', async () => {
	const { feed, push, shown } = await feedWithoutReloads(1, 5, {
		// Another tab had read it, so this changed nothing on the server.
		markRead: async () => ({ unreadCount: 1, unreadSequence: 5 }),
	})
	const opening = feed.open(get(feed).items[0])
	assert.equal(shown(), 0)
	push(1, 5)
	assert.equal(shown(), 0)
	await opening
	assert.equal(shown(), 1)
	feed.stop()
})

test("a reload's older count is ignored, while its Notifications show", async () => {
	const realtime = fakeRealtime()
	const page = (id: string, unreadCount: number, unreadSequence: number) => ({
		notifications: [post(id)],
		nextCursor: null,
		unreadCount,
		unreadSequence,
	})
	let answer = page('1', 1, 5)
	const feed = createNotificationFeed({ realtime, list: async () => answer })
	feed.start()
	await flush()
	answer = page('2', 9, 4)
	await realtime.refetch()
	assert.equal(get(feed).unreadCount, 1)
	assert.equal(get(feed).items[0].notificationId, '2')
	feed.stop()
})

test('another account starts its own order, and an answer to the one before is dropped', async () => {
	const realtime = fakeRealtime()
	const answer = deferred<{ unreadCount: number; unreadSequence: number }>()
	let sequence = 90
	const feed = createNotificationFeed({
		realtime,
		list: async () => ({
			notifications: [post('1')],
			nextCursor: null,
			unreadCount: 1,
			unreadSequence: sequence,
		}),
		markRead: () => answer.promise,
	})
	feed.start()
	await flush()
	const opening = feed.open(get(feed).items[0])
	feed.stop()
	sequence = 2
	feed.start()
	await flush()
	assert.equal(get(feed).unreadCount, 1)
	answer.resolve({ unreadCount: 7, unreadSequence: 91 })
	await opening
	assert.equal(get(feed).unreadCount, 1)
	realtime.emit('unread.changed', {
		userId: 'v',
		kind: 'notifications',
		unreadCount: 2,
		unreadSequence: 3,
	})
	assert.equal(get(feed).unreadCount, 2)
	feed.stop()
})

test('counts without a number (an API from before them) apply as they arrive, then the order resumes', async () => {
	const { feed, push, shown } = await feedWithoutReloads(2, 5)
	push(4)
	assert.equal(shown(), 4)
	push(9, 4)
	assert.equal(shown(), 4, 'an older number is still older')
	push(2, 5)
	assert.equal(shown(), 2, 'the last number again corrects what had none')
	push(6, 5)
	assert.equal(shown(), 2)
	push(3, 6)
	assert.equal(shown(), 3)
	feed.stop()
})
