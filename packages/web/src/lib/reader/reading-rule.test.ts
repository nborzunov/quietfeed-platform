import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readingFontOf, readingSizeOf } from './reading-rule.ts'

/** Runs app.html's inline pre-paint script against a fake browser. */
function prePaint(saved: Record<string, string>) {
	const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8')
	const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!
	const dataset: Record<string, string> = {}
	new Function('document', 'localStorage', 'matchMedia', script)(
		{
			querySelector: () => ({}),
			documentElement: { classList: { toggle() {} }, dataset },
		},
		{ getItem: (key: string) => saved[key] ?? null },
		() => ({ matches: false }),
	)
	return { font: dataset.readingFont, size: dataset.readingSize }
}

test('the pre-paint script and the reading settings agree', () => {
	for (const font of [null, 'sans', 'serif', 'comic'])
		for (const size of [null, '1', '2', '5', '6', 'huge', '12'])
			assert.deepEqual(
				prePaint({
					...(font && { 'reading-font': font }),
					...(size && { 'reading-size': size }),
				}),
				{ font: readingFontOf(font), size: readingSizeOf(size) },
				`stored font ${font}, size ${size}`,
			)
})

test('without a saved choice a Post is sans at the second size', () => {
	assert.deepEqual(prePaint({}), { font: 'sans', size: '2' })
})
