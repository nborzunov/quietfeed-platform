import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SubscriptionNotify } from '../api.ts'
import {
	applyNotifyChange,
	discardChanges,
	hasPendingChanges,
	notifyCount,
	pendingChanges,
	type SettingsValues,
	searchSubscriptions,
	timezoneOptions,
} from './rules.ts'

const off = { email: false }
const on = { email: true }
const sub = (over: Partial<SubscriptionNotify> = {}): SubscriptionNotify => ({
	rssLink: 'https://a.test/feed',
	feedTitle: 'Alpha',
	notify: false,
	email: false,
	...over,
})

test('turning Notify on preselects the enabled global channels', () => {
	assert.equal(applyNotifyChange(sub(), { notify: true }, on).email, true)
	assert.equal(applyNotifyChange(sub(), { notify: true }, off).email, false)
})

test('an explicit Email choice wins over preselection', () => {
	const next = applyNotifyChange(sub(), { notify: true, email: false }, on)
	assert.equal(next.email, false)
})

test('turning Notify off or already on keeps the saved Email choice', () => {
	const saved = sub({ notify: true, email: true })
	assert.equal(applyNotifyChange(saved, { notify: false }, off).email, true)
	assert.equal(applyNotifyChange(saved, { email: false }, on).notify, true)
	assert.equal(
		applyNotifyChange(sub({ notify: true }), { notify: true }, on).email,
		false,
	)
})

test('changing global Email never rewrites a saved choice', () => {
	const saved = sub({ notify: true, email: true })
	assert.equal(applyNotifyChange(saved, {}, off).email, true)
})

test('search matches titles, falling back to the link, ignoring case', () => {
	const list = [
		sub(),
		sub({ rssLink: 'https://b.test/x', feedTitle: undefined }),
	]
	assert.equal(searchSubscriptions(list, ' ALPH ').length, 1)
	assert.equal(searchSubscriptions(list, 'b.test').length, 1)
	assert.equal(searchSubscriptions(list, '').length, 2)
})

test('notifyCount counts Notify-on Subscriptions', () => {
	assert.equal(
		notifyCount([sub({ notify: true }), sub(), sub({ notify: true })]),
		2,
	)
})

test('timezone options include UTC and the saved zone', () => {
	const zones = timezoneOptions('Mars/Olympus')
	assert.ok(zones.includes('UTC'))
	assert.ok(zones.includes('Mars/Olympus'))
})

const values = (): SettingsValues => ({
	settings: {
		timezone: 'UTC',
		channels: { email: true },
		digest: {
			enabled: false,
			frequency: 'weekly',
			weekday: 5,
			time: '12:00',
			email: false,
		},
		search: { text: true },
	},
	subscriptions: [sub({ rssLink: 'a' }), sub({ rssLink: 'b' })],
})

test('an untouched draft has no pending changes in either tab', () => {
	for (const scope of ['general', 'notifications'] as const)
		assert.equal(
			hasPendingChanges(pendingChanges(values(), values(), scope)),
			false,
		)
})

test('pending changes are split by tab and list only what differs', () => {
	const draft = values()
	draft.settings.timezone = 'Asia/Tokyo'
	draft.settings.channels = { email: false }
	draft.settings.digest = { ...draft.settings.digest, enabled: true }
	draft.subscriptions = [
		sub({ rssLink: 'a', notify: true }),
		sub({ rssLink: 'b' }),
	]
	assert.deepEqual(pendingChanges(values(), draft, 'general'), {
		timezone: 'Asia/Tokyo',
		subscriptions: [],
	})
	assert.deepEqual(pendingChanges(values(), draft, 'notifications'), {
		channels: { email: false },
		digest: { enabled: true },
		subscriptions: [{ rssLink: 'a', notify: true, email: false }],
	})
})

test('changing a value back to the saved one leaves nothing pending', () => {
	const draft = values()
	draft.settings.digest = { ...draft.settings.digest, time: '08:00' }
	draft.settings.digest = { ...draft.settings.digest, time: '12:00' }
	assert.equal(
		hasPendingChanges(pendingChanges(values(), draft, 'notifications')),
		false,
	)
})

test('discarding one tab keeps the other tab’s draft', () => {
	const draft = values()
	draft.settings.timezone = 'Asia/Tokyo'
	draft.settings.channels = { email: false }
	const general = discardChanges(values(), draft, 'general')
	assert.equal(general.settings.timezone, 'UTC')
	assert.equal(general.settings.channels.email, false)
	const notifications = discardChanges(values(), draft, 'notifications')
	assert.equal(notifications.settings.timezone, 'Asia/Tokyo')
	assert.equal(notifications.settings.channels.email, true)
})
