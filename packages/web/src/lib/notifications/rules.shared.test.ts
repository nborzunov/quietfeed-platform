import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

for (const shared of [
	'../../../../api/src/domain/subscriptions/notifyChange.ts',
	'../../../../api/src/api/errorCodes.ts',
	'../../../../api/src/domain/shortcuts/shortcutCatalog.ts',
	'../../../../api/src/domain/userPosts/playback.ts',
])
	test(`${shared} imports nothing, so the web bundle never pulls in API code`, () => {
		const source = readFileSync(new URL(shared, import.meta.url), 'utf8')
		assert.doesNotMatch(source, /^\s*import\b/m, 'no import statements')
		assert.doesNotMatch(source, /^\s*export\b[^\n]*\bfrom\s/m, 'no re-exports')
		assert.doesNotMatch(
			source,
			/\bimport\s*\(|\brequire\s*\(/,
			'no dynamic imports',
		)
	})
