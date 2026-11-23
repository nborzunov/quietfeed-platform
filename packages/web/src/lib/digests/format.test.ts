import assert from 'node:assert/strict'
import { test } from 'node:test'
import { digestDate, digestTitle } from './format.ts'

const now = new Date('2026-11-23T15:00:00')

test('daily Digests show their day, weekly ones their range', () => {
	const daily = {
		frequency: 'daily' as const,
		periodStart: '2026-11-22T12:00:00',
		periodEnd: '2026-11-23T12:00:00',
	}
	assert.equal(digestTitle(daily), 'Daily Digest')
	assert.equal(digestDate(daily, now), 'Monday 23 November')
	const weekly = {
		frequency: 'weekly' as const,
		periodStart: '2026-11-13T12:00:00',
		periodEnd: '2026-11-20T12:00:00',
	}
	assert.equal(digestTitle(weekly), 'Weekly Digest')
	assert.equal(digestDate(weekly, now).replace(/\s/g, ' '), '13–20 November')
	assert.equal(
		digestDate({ ...daily, periodEnd: '2025-12-31T12:00:00' }, now),
		'Wednesday, 31 December 2025',
	)
	assert.equal(digestDate({ ...daily, periodEnd: 'nonsense' }, now), '')
})
