import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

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
