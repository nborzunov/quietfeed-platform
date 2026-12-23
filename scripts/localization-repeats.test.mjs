import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { catalogs, checkSources } from './localization-check.mjs'
import { readMessages, repeats } from './localization-repeats.mjs'

const [web, api] = catalogs
const catalog = `
const posts = (count: number) => \`\${count} \${count === 1 ? 'Post' : 'Posts'}\`
export const messages = {
	later: 'Later',
	remove: 'Delete',
	saved: 'Changes saved',
	offline: 'You’re offline. Check your connection, then try again.',
	openPost: (title: string) => \`Open post: \${title}\`,
	bell: (unread: number) =>
		unread > 0 ? \`Notifications, \${unread} unread\` : 'Notifications',
	path: (names: readonly string[]) => names.join(' › '),
	digest: { heading: (every: 'daily' | 'weekly') => \`Your \${every} Digest\`, posts },
	days: ['Monday', 'Tuesday'],
} as const
`
const check = (source, file = 'tests/ui/example.spec.ts') =>
	repeats(
		new Map([
			[file.startsWith('packages/api/') ? api : web, catalog],
			[file, source],
		]),
	).map((item) => item.use)

const unit = 'packages/web/src/lib/example.test.ts'
const rejected = [
	['a label', `page.getByText('Changes saved')`, 'm.saved'],
	['one word', `page.getByRole('button', { name: 'Later' })`, 'm.later'],
	[
		'a word that is also a key name',
		`page.getByRole('button', { name: 'Delete' })`,
		'm.remove',
	],
	[
		'straight quotes',
		`getByText("You're offline. Check your connection, then try again.")`,
		'm.offline',
	],
	['a list', `expect(rows).toHaveText(['Later', x])`, 'm.later'],
	[
		'a table',
		`for (const [a, b] of [['/later', 'Later']]) open(a, b)`,
		'm.later',
	],
	['a constant', `const note = 'Changes saved'`, 'm.saved'],
	[
		'a condition',
		`getByRole('link', { name: phone ? 'Later' : x })`,
		'm.later',
	],
	[
		'a filled name',
		`getByRole('link', { name: 'Open post: Tools' })`,
		'm.openPost',
	],
	[
		'a filled count',
		`expect(bell).toHaveAttribute('aria-label', 'Notifications, 12 unread')`,
		'm.bell',
	],
	['a literal argument', `getByText('Your weekly Digest')`, 'm.digest.heading'],
	['a shared function', `getByText('4 Posts')`, 'm.digest.posts'],
	[
		'a template',
		'getByRole("link", { name: `Open post: ${title}` })',
		'm.openPost',
	],
	['a regex', `getByRole('link', { name: /^Open post:/ })`, 'm.openPost'],
	[
		'a regex with a class',
		`getByText(/^Notifications, \\d+ unread$/)`,
		'm.bell',
	],
	[
		'a message in longer text',
		`expect(x).toHaveText('Changes saved: 3 files')`,
		'm.saved',
	],
	['a label in longer text', `getByText('Later · 3')`, 'm.later'],
	['a label in a regex', `getByRole('tab', { name: /^Later:/ })`, 'm.later'],
	['the first two words', `getByText('Changes sav')`, 'm.saved'],
	[
		'part of a sentence',
		`expect(alert).toContainText('Check your connection')`,
		'm.offline',
	],
	[
		'hasText of a locator',
		`page.locator('p', { hasText: 'Changes saved' })`,
		'm.saved',
	],
	[
		'text that must be absent',
		`expect(x).not.toContainText('Check your connection')`,
		'm.offline',
	],
]
for (const [name, source, key] of rejected)
	test(`rejects ${name}`, () => assert.deepEqual(check(source), [key]))

test('rejects repeats in unit tests', () => {
	assert.deepEqual(check(`assert.equal(text, 'Changes saved')`, unit), [
		'm.saved',
	])
	assert.deepEqual(check(`assert.match(text, /Changes saved/)`, unit), [
		'm.saved',
	])
	assert.deepEqual(check(`assert.equal(label, 'Later')`, unit), ['m.later'])
	assert.deepEqual(
		check(
			`assert.ok(html.includes('Changes saved'))`,
			'packages/api/src/mail.test.ts',
		),
		['m.saved'],
	)
})

const accepted = [
	[
		'the catalog',
		`getByText(m.saved); getByRole('link', { name: m.openPost('Tools') })`,
	],
	[
		'a test name',
		`test('Changes saved', () => {}); test.describe('Later', () => {})`,
	],
	['a skip reason', `test.skip(phone, 'Changes saved')`],
	['a pressed key', `page.keyboard.press('Delete')`],
	['a selector', `page.locator('[title="Later"]')`],
	[
		'fixture text',
		`getByRole('link', { name: 'The quiet craft of maintaining' })`,
	],
	['an object key', `const x = { Later: 1 }`],
	['a comment', `// Changes saved\nrun()`],
	['two shared words', `getByText('your connection')`],
	['a longer sentence', `expect(x).not.toContainText('Changes saved twice')`],
	['a code word', `expect(kind).toBe('unread')`],
	['a written date', `getByText(/Monday,? 19 November/)`],
	['a regex of code', `expect(page).toHaveURL(/\\/later$/)`],
]
for (const [name, source] of accepted)
	test(`accepts ${name}`, () => assert.deepEqual(check(source), []))

test('accepts failure messages, key events and fixture names in unit tests', () => {
	for (const source of [
		`assert.ok(done, 'Changes saved')`,
		`assert.equal(a, b, 'Changes saved')`,
		`press(key('Delete'))`,
		`const topic = { name: 'Later' }`,
	])
		assert.deepEqual(check(source, unit), [])
})

test('only tests are held to it, and a policy can excuse one', () => {
	const file = 'tests/ui/example.spec.ts'
	const sources = new Map([
		[web, catalog],
		[file, `page.getByText('Changes saved')`],
	])
	assert.equal(checkSources(sources)[0].rule, 'repeated-text')
	const exceptions = [
		{
			file,
			rule: 'repeated-text',
			value: 'Changes saved',
			reason: 'The words themselves are what this test is about.',
		},
	]
	assert.deepEqual(checkSources(sources, { exceptions }), [])
	assert.deepEqual(check(`run('Changes saved')`, 'scripts/x.test.mjs'), [])
})

/*
 * The real catalogs: every message, written out in a browser test, is reported.
 * A new kind of message that the rule can't read fails here.
 */
for (const file of catalogs)
	test(`finds every message of ${file}`, () => {
		const source = fs.readFileSync(file, 'utf8')
		const messages = readMessages(file, source)
			.map((item) => ({
				...item,
				text: item.text
					.replaceAll('\u0001', 'Zebra')
					.replaceAll('\u0002', '42'),
				own: item.text.replace(/[\u0001\u0002]/g, ''),
			}))
			// Nothing but what it is given, and a few letters: `${a} › ${b}`, `in ${a}`.
			.filter((item) =>
				item.own === item.text
					? /\p{L}/u.test(item.own)
					: (item.own.match(/\p{L}/gu) ?? []).length >= 4,
			)
		assert.ok(messages.length > 20)
		const spec = messages
			.map((item) => `page.getByText(${JSON.stringify(item.text)})`)
			.join('\n')
		const lines = new Set(
			repeats(
				new Map([
					[file, source],
					['tests/ui/all.spec.ts', spec],
				]),
			).map((item) => item.line),
		)
		assert.deepEqual(
			messages.filter((_, index) => !lines.has(index + 1)),
			[],
		)
	})
