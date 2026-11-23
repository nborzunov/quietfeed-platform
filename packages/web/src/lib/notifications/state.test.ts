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

function setup(settings = base()) {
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
			const row = list.find((s) => s.rssLink === change.rssLink)!
			return {
				...row,
				notify: change.notify ?? row.notify,
				email: change.email ?? false,
			}
		},
		disableAll: async () => {
			calls.push('disable-all')
			list = list.map((s) => ({ ...s, notify: false }))
			return { disabled: 1 }
		},
	})
	return { state, calls }
}

test('the browser time zone is saved on first visit', async () => {
	const { state, calls } = setup()
	await state.load()
	assert.deepEqual(calls, ['timezone:Europe/Berlin'])
	assert.equal(get(state).settings?.timezone, 'Europe/Berlin')
})

test('a saved time zone is not replaced by detection', async () => {
	const { state, calls } = setup({ ...base(), timezone: 'Asia/Tokyo' })
	await state.load()
	assert.deepEqual(calls, [])
})

test('turning global Email off changes only the channel', async () => {
	const { state, calls } = setup({ ...base(), timezone: 'UTC' })
	await state.load()
	await state.setEmailChannel(false)
	assert.deepEqual(calls, ['channels:false'])
	assert.equal(get(state).subscriptions[0]!.email, true)
})

test('turning Notify on preselects the global Email channel', async () => {
	const { state } = setup({ ...base(), timezone: 'UTC' })
	await state.load()
	const pending = state.setNotify('b', { notify: true })
	const optimistic = get(state).subscriptions.find((s) => s.rssLink === 'b')!
	assert.equal(optimistic.notify, true)
	assert.equal(optimistic.email, true)
	await pending
})

test('a failed Notify change is rolled back with a message', async () => {
	const state = createNotificationSettingsState({
		getSettings: async () => ({ ...base(), timezone: 'UTC' }),
		listSubscriptions: async () => subs(),
		updateSubscription: async () => {
			throw new Error('nope')
		},
	})
	await state.load()
	await state.setNotify('b', { notify: true })
	assert.equal(get(state).subscriptions[1]!.notify, false)
	assert.ok(get(state).message)
})

test('a Digest change does not save the time zone again', async () => {
	const { state, calls } = setup()
	await state.load()
	calls.length = 0
	await state.setDigest({ enabled: true })
	assert.deepEqual(calls, ['digest:{"enabled":true}'])
})

test('disable-all names the current count and turns every Notify off', async () => {
	const { state, calls } = setup({ ...base(), timezone: 'UTC' })
	await state.load()
	state.setDisableAllOpen(true)
	assert.equal(get(state).disableAllCount, 1)
	await state.confirmDisableAll()
	assert.deepEqual(calls, ['disable-all'])
	assert.ok(get(state).subscriptions.every((s) => !s.notify))
	assert.equal(get(state).disableAllOpen, false)
})
