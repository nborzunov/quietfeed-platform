import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { NotificationSettings, SubscriptionNotify } from '../api.ts'
import { createNotificationSettingsState } from './state.ts'

const base = (): NotificationSettings => ({
	timezone: null,
	channels: { email: true },
	digest: {
		enabled: false,
		frequency: 'daily',
		weekday: 5,
		time: '12:00',
		email: false,
	},
})
const subs = (): SubscriptionNotify[] => [
	{ rssLink: 'a', feedTitle: 'A', notify: true, email: true },
	{ rssLink: 'b', feedTitle: 'B', notify: false, email: false },
]

function setup(
	settings = base(),
	fail: { channels?: boolean; subscription?: boolean } = {},
) {
	const calls: string[] = []
	let list = subs()
	let stored = settings
	const state = createNotificationSettingsState({
		detectTimezone: () => 'Europe/Berlin',
		getSettings: async () => stored,
		listSubscriptions: async () => list,
		updateTimezone: async (timezone) => {
			calls.push(`timezone:${timezone}`)
			stored = { ...stored, timezone }
			return stored
		},
		updateChannels: async (channels) => {
			calls.push(`channels:${channels.email}`)
			if (fail.channels) throw new Error('nope')
			stored = { ...stored, channels }
			return stored
		},
		updateDigest: async (change) => {
			calls.push(`digest:${JSON.stringify(change)}`)
			stored = { ...stored, digest: { ...stored.digest, ...change } }
			return stored
		},
		updateSubscription: async (change) => {
			calls.push(`notify:${JSON.stringify(change)}`)
			if (fail.subscription) throw new Error('nope')
			list = list.map((s) =>
				s.rssLink === change.rssLink
					? {
							...s,
							notify: change.notify ?? s.notify,
							email: change.email ?? s.email,
						}
					: s,
			)
			return list.find((s) => s.rssLink === change.rssLink)!
		},
		disableAll: async () => {
			calls.push('disable-all')
			list = list.map((s) => ({ ...s, notify: false }))
			return { disabled: 1 }
		},
	})
	return { state, calls }
}

async function loaded(settings = { ...base(), timezone: 'UTC' }) {
	const setupResult = setup(settings)
	await setupResult.state.load()
	setupResult.calls.length = 0
	return setupResult
}

test('the browser time zone is saved silently on first visit', async () => {
	const { state, calls } = setup()
	await state.load()
	assert.deepEqual(calls, ['timezone:Europe/Berlin'])
	assert.equal(get(state).settings?.timezone, 'Europe/Berlin')
	assert.equal(get(state).dirty.general, false)
})

test('a saved time zone is not replaced by detection', async () => {
	const { state, calls } = setup({ ...base(), timezone: 'Asia/Tokyo' })
	await state.load()
	assert.deepEqual(calls, [])
})

test('edits change only the draft and mark their own tab unsaved', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	assert.deepEqual(get(state).dirty, { general: true, notifications: false })
	state.setEmailChannel(false)
	state.setDigest({ enabled: true })
	state.setNotify('b', { notify: true })
	assert.deepEqual(get(state).dirty, { general: true, notifications: true })
	assert.equal(get(state).settings?.channels.email, false)
	assert.equal(get(state).subscriptions[1]!.notify, true)
	assert.deepEqual(calls, [])
	assert.equal(state.hasUnsaved(), true)
})

test('changing a value back clears the unsaved state', async () => {
	const { state } = await loaded()
	state.setEmailChannel(false)
	state.setEmailChannel(true)
	assert.equal(get(state).dirty.notifications, false)
})

test('turning Notify on preselects the drafted Email channel', async () => {
	const { state } = await loaded()
	state.setNotify('b', { notify: true })
	assert.equal(get(state).subscriptions[1]!.email, true)
	state.setNotify('b', { notify: false })
	state.setEmailChannel(false)
	state.setNotify('b', { notify: true })
	assert.equal(get(state).subscriptions[1]!.email, false)
})

test('Save sends only the tab’s changes, then reports saved', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	state.setEmailChannel(false)
	state.setDigest({ enabled: true, time: '08:30' })
	state.setNotify('b', { notify: true })
	await state.save('notifications')
	assert.deepEqual(calls.sort(), [
		'channels:false',
		'digest:{"enabled":true,"time":"08:30"}',
		'notify:{"rssLink":"b","notify":true,"email":false}',
	])
	assert.deepEqual(get(state).dirty, { general: true, notifications: false })
	assert.equal(get(state).saveStatus.notifications, 'saved')
	calls.length = 0
	await state.save('general')
	assert.deepEqual(calls, ['timezone:Asia/Tokyo'])
	assert.equal(state.hasUnsaved(), false)
})

test('a partial failure keeps only the failed changes unsaved', async () => {
	const { state, calls } = setup(
		{ ...base(), timezone: 'UTC' },
		{ channels: true },
	)
	await state.load()
	state.setEmailChannel(false)
	state.setDigest({ enabled: true })
	await state.save('notifications')
	assert.equal(get(state).saveStatus.notifications, 'error')
	assert.ok(get(state).saveMessage.notifications)
	assert.equal(get(state).dirty.notifications, true)
	calls.length = 0
	state.discard('notifications')
	// The Digest was saved; only the failed Email change is put back.
	assert.equal(get(state).settings?.digest.enabled, true)
	assert.equal(get(state).settings?.channels.email, true)
	assert.equal(get(state).dirty.notifications, false)
	assert.deepEqual(calls, [])
})

test('a failed Subscription change stays in the draft for another try', async () => {
	const { state } = setup(
		{ ...base(), timezone: 'UTC' },
		{ subscription: true },
	)
	await state.load()
	state.setNotify('b', { notify: true })
	await state.save('notifications')
	assert.equal(get(state).subscriptions[1]!.notify, true)
	assert.equal(get(state).dirty.notifications, true)
	assert.equal(get(state).saveStatus.notifications, 'error')
})

test('Discard puts one tab back to the saved values', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	state.setNotify('a', { email: false })
	state.discard('notifications')
	assert.equal(get(state).subscriptions[0]!.email, true)
	assert.equal(get(state).settings?.timezone, 'Asia/Tokyo')
	assert.deepEqual(get(state).dirty, { general: true, notifications: false })
	assert.deepEqual(calls, [])
})

test('leaving asks first only while changes are unsaved', async () => {
	const { state } = await loaded()
	let left = 0
	state.requestLeave(() => left++)
	assert.equal(left, 1)
	state.setDigest({ enabled: true })
	state.requestLeave(() => left++)
	assert.equal(left, 1)
	assert.equal(get(state).leaveOpen, true)
	state.cancelLeave()
	assert.equal(get(state).leaveOpen, false)
	assert.equal(get(state).dirty.notifications, true)
	state.requestLeave(() => left++)
	state.confirmLeave()
	assert.equal(left, 2)
	assert.equal(get(state).dirty.notifications, false)
	assert.equal(get(state).leaveOpen, false)
})

test('leaving one tab only asks about that tab', async () => {
	const { state } = await loaded()
	let left = 0
	state.setTimezone('Asia/Tokyo')
	state.requestLeave(() => left++, 'notifications')
	assert.equal(left, 1)
	state.requestLeave(() => left++, 'general')
	assert.equal(get(state).leaveOpen, true)
	state.confirmLeave()
	assert.equal(left, 2)
	assert.equal(get(state).settings?.timezone, 'UTC')
})

test('turn off all names the saved count, applies at once and keeps other edits', async () => {
	const { state, calls } = await loaded()
	state.setNotify('b', { notify: true })
	state.setDigest({ enabled: true })
	state.setDisableAllOpen(true)
	assert.equal(get(state).disableAllCount, 1)
	await state.confirmDisableAll()
	assert.deepEqual(calls, ['disable-all'])
	assert.ok(get(state).subscriptions.every((s) => !s.notify))
	assert.equal(get(state).disableAllOpen, false)
	assert.equal(get(state).settings?.digest.enabled, true)
	assert.equal(get(state).dirty.notifications, true)
})
