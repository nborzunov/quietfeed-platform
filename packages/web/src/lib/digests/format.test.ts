import assert from 'node:assert/strict'
import { test } from 'node:test'
import { locale, messages as m } from '../i18n/en.ts'
import { digestDate, digestTitle } from './format.ts'

const now = new Date('2026-11-23T15:00:00')

test('daily Digests show their day, weekly ones their range', () => {
	const daily = {
		frequency: 'daily' as const,
		periodStart: '2026-11-22T12:00:00',
		periodEnd: '2026-11-23T12:00:00',
	}
	assert.equal(digestTitle(daily), m.digests.daily)
	assert.equal(digestDate(daily, now), 'Monday 23 November')
	const weekly = {
		frequency: 'weekly' as const,
		periodStart: '2026-11-13T12:00:00',
		periodEnd: '2026-11-20T12:00:00',
	}
	assert.equal(digestTitle(weekly), m.digests.weekly)
	// ICU versions differ in the range separator and its spacing, so the
	// expectation comes from the same Intl API and the parts that matter are
	// checked on their own.
	const range = digestDate(weekly, now)
	assert.equal(
		range,
		new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'long',
		}).formatRange(new Date(weekly.periodStart), new Date(weekly.periodEnd)),
	)
	assert.match(range, /^13\s*[–-]\s*20\s+November$/u)
	assert.equal(range.match(/November/g)?.length, 1)
	assert.match(
		digestDate({ ...daily, periodEnd: '2025-12-31T12:00:00' }, now),
		/^Wednesday,? 31 December 2025$/,
	)
	assert.equal(digestDate({ ...daily, periodEnd: 'nonsense' }, now), '')
})
