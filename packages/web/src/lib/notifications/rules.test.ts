import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SubscriptionNotify } from '../api.ts'
import {
	applyNotifyChange,
	emailInputDisabled,
	notifyCount,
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

test('every Email input is disabled exactly while global Email is off', () => {
	assert.equal(emailInputDisabled(off), true)
	assert.equal(emailInputDisabled(on), false)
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
