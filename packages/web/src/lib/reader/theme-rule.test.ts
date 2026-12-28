import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { themeOf } from './theme-rule.ts'

/** Runs app.html's inline pre-paint script against a fake browser. */
function prePaint(stored: string | null, systemDark: boolean) {
	const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8')
	const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!
	const meta = { content: 'light dark' }
	const classes = new Set<string>()
	const document = {
		querySelector: () => meta,
		documentElement: {
			dataset: {},
			classList: {
				toggle: (name: string, on: boolean) =>
					on ? classes.add(name) : classes.delete(name),
			},
		},
	}
	const localStorage = { getItem: () => stored }
	const matchMedia = () => ({ matches: systemDark })
	new Function('document', 'localStorage', 'matchMedia', script)(
		document,
		localStorage,
		matchMedia,
	)
	return { dark: classes.has('dark'), colorScheme: meta.content }
}

test('the pre-paint script and the theme controller apply the same theme', () => {
	for (const stored of [null, 'light', 'dark', 'sepia'])
		for (const systemDark of [false, true])
			assert.deepEqual(
				prePaint(stored, systemDark),
				themeOf(stored, systemDark),
				`stored ${stored}, system dark ${systemDark}`,
			)
})
