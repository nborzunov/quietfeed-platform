import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { applyNotifyChange as domainRule } from '../../../../api/src/domain/subscriptions/notifyChange.ts'
import { applyNotifyChange } from './rules.ts'

test('the optimistic Notify change is the API domain rule itself', () => {
	for (const notify of [false, true])
		for (const email of [false, true])
			for (const change of [
				{},
				{ notify: true },
				{ notify: false },
				{ email: true },
				{ email: false },
				{ notify: true, email: false },
				{ notify: false, email: true },
			])
				for (const globalEmail of [false, true]) {
					const shown = applyNotifyChange(
						{ rssLink: 'r', notify, email },
						change,
						{ email: globalEmail },
					)
					assert.deepEqual(
						{ notify: shown.notify, email: shown.email },
						domainRule({ notify, email }, change, globalEmail),
					)
				}
})

test('the shared rule file imports nothing, so the web bundle never pulls in API code', () => {
	const source = readFileSync(
		new URL(
			'../../../../api/src/domain/subscriptions/notifyChange.ts',
			import.meta.url,
		),
		'utf8',
	)
	assert.doesNotMatch(source, /^\s*import\b/m, 'no import statements')
	assert.doesNotMatch(source, /^\s*export\b[^\n]*\bfrom\s/m, 'no re-exports')
	assert.doesNotMatch(
		source,
		/\bimport\s*\(|\brequire\s*\(/,
		'no dynamic imports',
	)
})
