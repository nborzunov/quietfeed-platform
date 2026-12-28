import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import {
	ApiError,
	type NotificationSettings,
	type SubscriptionNotify,
} from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { createNotificationSettingsState } from './state.ts'

const base = (): NotificationSettings => ({
	timezone: null,
	channels: { email: true, push: false },
	digest: {
		enabled: false,
		frequency: 'daily',
		weekday: 5,
		time: '12:00',
		email: false,
		push: false,
	},
	search: { text: true },
})
const subs = (): SubscriptionNotify[] => [
	{ rssLink: 'a', feedTitle: 'A', notify: true, email: true, push: false },
	{ rssLink: 'b', feedTitle: 'B', notify: false, email: false, push: false },
]

function setup(
	settings = base(),
	fail: {
		channels?: boolean
		digest?: boolean
		subscription?: boolean
		timezone?: boolean
		search?: boolean
	} = {},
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
			if (fail.timezone) throw new ApiError(400, 'invalid-timezone')
			stored = { ...stored, timezone }
			return stored
		},
		updateChannels: async (channels) => {
			calls.push(`channels:${Object.values(channels)}`)
			if (fail.channels) throw new ApiError(503, 'unavailable')
			stored = {
				...stored,
				channels: { ...stored.channels, ...channels },
			}
			return stored
		},
		updateSearch: async (search) => {
			calls.push(`search:${search.text}`)
			if (fail.search) throw new ApiError(503, 'unavailable')
			stored = { ...stored, search }
			return stored
		},
		onSearchSaved: () => calls.push('account read again'),
		updateDigest: async (change) => {
			calls.push(`digest:${JSON.stringify(change)}`)
			if (fail.digest) throw new ApiError(400, 'invalid-digest-settings')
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
							push: change.push ?? s.push,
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

const dirtyOf = (state: ReturnType<typeof setup>['state']) => ({
	general: get(state).save.general.dirty,
	notifications: get(state).save.notifications.dirty,
})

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
	assert.equal(get(state).save.general.dirty, false)
})

test('a saved time zone is not replaced by detection', async () => {
	const { state, calls } = setup({ ...base(), timezone: 'Asia/Tokyo' })
	await state.load()
	assert.deepEqual(calls, [])
})

test('edits change only the draft and mark their own tab unsaved', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	assert.deepEqual(dirtyOf(state), { general: true, notifications: false })
	state.setEmailChannel(false)
	state.setDigest({ enabled: true })
	state.setNotify('b', { notify: true })
	assert.deepEqual(dirtyOf(state), { general: true, notifications: true })
	assert.equal(get(state).settings?.channels.email, false)
	assert.equal(get(state).subscriptions[1]!.notify, true)
	assert.deepEqual(calls, [])
	assert.equal(state.hasUnsaved(), true)
})

test('changing a value back clears the unsaved state', async () => {
	const { state } = await loaded()
	state.setEmailChannel(false)
	state.setEmailChannel(true)
	assert.equal(get(state).save.notifications.dirty, false)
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
		'notify:{"rssLink":"b","notify":true,"email":false,"push":false}',
	])
	assert.deepEqual(dirtyOf(state), { general: true, notifications: false })
	assert.equal(get(state).save.notifications.status, 'saved')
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
	assert.equal(get(state).save.notifications.status, 'partly-saved')
	assert.equal(get(state).save.notifications.message, m.errors.unavailable)
	assert.equal(get(state).save.notifications.dirty, true)
	calls.length = 0
	state.discard('notifications')
	// The Digest was saved; only the failed Email change is put back.
	assert.equal(get(state).settings?.digest.enabled, true)
	assert.equal(get(state).settings?.channels.email, true)
	assert.equal(get(state).save.notifications.dirty, false)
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
	assert.equal(get(state).save.notifications.dirty, true)
	assert.equal(get(state).save.notifications.status, 'failed')
})

test('Discard puts one tab back to the saved values', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	state.setNotify('a', { email: false })
	state.discard('notifications')
	assert.equal(get(state).subscriptions[0]!.email, true)
	assert.equal(get(state).settings?.timezone, 'Asia/Tokyo')
	assert.deepEqual(dirtyOf(state), { general: true, notifications: false })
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
	assert.equal(get(state).save.notifications.dirty, true)
	state.requestLeave(() => left++)
	state.confirmLeave()
	assert.equal(left, 2)
	assert.equal(get(state).save.notifications.dirty, false)
	assert.equal(get(state).leaveOpen, false)
})

test('drafts belong to the page, not the tab: leaving the page discards every tab', async () => {
	const { state } = await loaded()
	let left = 0
	state.setTimezone('Asia/Tokyo')
	state.setDigest({ enabled: true })
	state.requestLeave(() => left++)
	assert.equal(get(state).leaveOpen, true)
	state.confirmLeave()
	assert.equal(left, 1)
	assert.equal(get(state).settings?.timezone, 'UTC')
	assert.equal(get(state).settings?.digest.enabled, false)
	assert.equal(state.hasUnsaved(), false)
})

test('when every write fails the whole Save failed, with one reason for all of them', async () => {
	const { state } = setup(
		{ ...base(), timezone: 'UTC' },
		{ channels: true, digest: true },
	)
	await state.load()
	state.setEmailChannel(false)
	state.setDigest({ enabled: true })
	await state.save('notifications')
	const { status, message } = get(state).save.notifications
	assert.equal(status, 'failed')
	// The most actionable reason leads, and every distinct reason is there.
	assert.equal(
		message,
		`${m.errors.invalidDigestSettings} ${m.errors.unavailable}`,
	)
})

test('the same reason for several failed writes is said once', async () => {
	const { state } = setup(
		{ ...base(), timezone: 'UTC' },
		{ subscription: true },
	)
	await state.load()
	state.setNotify('a', { notify: false })
	state.setNotify('b', { notify: true })
	await state.save('notifications')
	assert.equal(get(state).save.notifications.status, 'failed')
	assert.equal(get(state).save.notifications.message, m.errors.server)
})

test('turn off all is refused while the tab has unsaved changes, so no draft is dropped', async () => {
	const { state, calls } = await loaded()
	assert.equal(get(state).disableAllBlocked, false)
	state.setNotify('b', { notify: true })
	assert.equal(get(state).disableAllBlocked, true)
	state.setDisableAllOpen(true)
	assert.equal(get(state).disableAllOpen, false)
	await state.confirmDisableAll()
	assert.deepEqual(calls, [])
	assert.equal(get(state).subscriptions[1]!.notify, true)
	// Saving (or discarding) lifts the block.
	await state.save('notifications')
	assert.equal(get(state).disableAllBlocked, false)
	assert.equal(get(state).disableAllCount, 2)
})

test('turn off all names the saved count and applies at once', async () => {
	const { state, calls } = await loaded()
	state.setTimezone('Asia/Tokyo')
	assert.equal(get(state).disableAllCount, 1)
	state.setDisableAllOpen(true)
	assert.equal(get(state).disableAllOpen, true)
	await state.confirmDisableAll()
	assert.deepEqual(calls, ['disable-all'])
	assert.ok(get(state).subscriptions.every((s) => !s.notify))
	assert.equal(get(state).disableAllCount, 0)
	assert.equal(get(state).disableAllOpen, false)
	// An unsaved edit on another tab is kept.
	assert.equal(get(state).settings?.timezone, 'Asia/Tokyo')
	assert.deepEqual(dirtyOf(state), { general: true, notifications: false })
})

/** A promise resolved from outside, to pause a request mid-flight. */
function deferred<T>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((done) => (resolve = done))
	return { promise, resolve }
}

test('disposed mid-load (the account changed), it writes nothing', async () => {
	const settings = deferred<NotificationSettings>()
	const writes: string[] = []
	const state = createNotificationSettingsState({
		detectTimezone: () => 'Europe/Berlin',
		getSettings: () => settings.promise,
		listSubscriptions: async () => subs(),
		updateTimezone: async (timezone) => {
			writes.push(`timezone:${timezone}`)
			return { ...base(), timezone }
		},
	})
	const loading = state.load()
	state.dispose()
	settings.resolve(base())
	await loading
	assert.deepEqual(writes, [], 'the new account keeps its own time zone')
})

test('disposed mid-save (the account changed), the old drafts are not sent', async () => {
	const timezone = deferred<NotificationSettings>()
	const writes: string[] = []
	let calls = 0
	const state = createNotificationSettingsState({
		detectTimezone: () => 'Europe/Berlin',
		getSettings: async () => base(),
		listSubscriptions: async () => subs(),
		updateTimezone: (zone) => {
			writes.push(`timezone:${zone}`)
			// The silent save on load fails; the one before Save hangs.
			if (calls++ === 0) return Promise.reject(new Error('down'))
			return timezone.promise
		},
		updateChannels: async (channels) => {
			writes.push(`channels:${channels.email}`)
			return base()
		},
		updateDigest: async (change) => {
			writes.push(`digest:${JSON.stringify(change)}`)
			return { ...base(), digest: { ...base().digest, ...change } }
		},
		updateSubscription: async (change) => {
			writes.push(`notify:${change.rssLink}`)
			return { ...subs()[0]!, ...change }
		},
	})
	await state.load()
	state.setEmailChannel(false)
	state.setDigest({ enabled: true })
	state.setNotify('b', { notify: true })
	// No zone saved yet: Save first saves the browser's zone, then the drafts.
	const saving = state.save('notifications')
	await new Promise((resolve) => setTimeout(resolve, 0))
	state.dispose()
	timezone.resolve({ ...base(), timezone: 'Europe/Berlin' })
	await saving
	assert.ok(
		!writes.some((w) => /^(channels|digest|notify)/.test(w)),
		writes.join(),
	)
})

test('disposed before confirming Turn off all, it is not sent', async () => {
	const writes: string[] = []
	const state = createNotificationSettingsState({
		detectTimezone: () => null,
		getSettings: async () => ({ ...base(), timezone: 'UTC' }),
		listSubscriptions: async () => subs(),
		disableAll: async () => {
			writes.push('disable-all')
			return { disabled: 1 }
		},
	})
	await state.load()
	state.setDisableAllOpen(true)
	state.dispose()
	await state.confirmDisableAll()
	assert.deepEqual(writes, [])
})

test('searching inside Posts is a General draft; saving it reads the account again', async () => {
	const { state, calls } = await loaded()
	state.setSearchText(false)
	assert.deepEqual(dirtyOf(state), { general: true, notifications: false })
	state.discard('notifications')
	assert.equal(get(state).settings?.search.text, false)
	state.discard('general')
	assert.equal(get(state).settings?.search.text, true)

	state.setSearchText(false)
	await state.save('general')
	assert.deepEqual(calls, ['search:false', 'account read again'])
	assert.equal(get(state).save.general.status, 'saved')
	assert.equal(get(state).saved?.settings.search.text, false)

	state.setTimezone('Asia/Tokyo')
	await state.save('general')
	assert.deepEqual(calls.slice(2), ['timezone:Asia/Tokyo'])
})

test('a failed save keeps the search draft and says why', async () => {
	const { state, calls } = setup(
		{ ...base(), timezone: 'UTC' },
		{ search: true },
	)
	await state.load()
	state.setSearchText(false)
	await state.save('general')
	assert.deepEqual(calls, ['search:false'])
	const { status, dirty, message } = get(state).save.general
	assert.deepEqual([status, dirty], ['failed', true])
	assert.equal(message, new ApiError(503, 'unavailable').message)
	assert.equal(get(state).settings?.search.text, false)
})

test('each channel is its own choice, and only the changed one is sent', async () => {
	const { state, calls } = await loaded()
	state.setPushChannel(true)
	assert.deepEqual(get(state).settings?.channels, { email: true, push: true })
	state.setEmailChannel(false)
	assert.deepEqual(get(state).settings?.channels, { email: false, push: true })
	state.setEmailChannel(true)
	await state.save('notifications')
	assert.deepEqual(calls, ['channels:true'])
	assert.deepEqual(get(state).saved?.settings.channels, {
		email: true,
		push: true,
	})
	assert.equal(get(state).save.notifications.status, 'saved')
})

test('a saved Push choice of a Subscription is kept as the API answered it', async () => {
	const { state } = await loaded()
	state.setNotify('b', { push: true })
	await state.save('notifications')
	assert.equal(get(state).saved?.subscriptions[1]!.push, true)
	assert.equal(get(state).save.notifications.dirty, false)
})
