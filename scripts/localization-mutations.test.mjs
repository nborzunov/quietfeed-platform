import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readSources } from './localization-check.mjs'
import { missedMutations, readCatalogs } from './localization-mutations.mjs'

test('inline text is reported everywhere the app uses a message', async () => {
	const { total, missed } = missedMutations(readSources(), await readCatalogs())
	assert.ok(total > 600, `only ${total} uses found: the search is broken`)
	assert.deepEqual(missed, [], 'teach localization-trace.mjs to follow these')
})

test('the measurement notices text the checker cannot see', () => {
	const sources = new Map([
		[
			'packages/web/src/lib/a.ts',
			"import { messages as m } from './i18n/en.ts'\nexternal(m.save)\n",
		],
	])
	const { total, missed } = missedMutations(sources, { web: { save: 'Save' } })
	assert.equal(total, 1)
	assert.deepEqual(missed, ['packages/web/src/lib/a.ts:2 m.save'])
})
