import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
	featureOf,
	featureSpecs,
	otherChecks,
	parseArgs,
	relatedTests,
	runCommands,
} from './related-tests.mjs'

const files = [
	'packages/api/src/domain/digests/digest.ts',
	'packages/api/src/domain/digests/digest.test.ts',
	'packages/api/src/application/digests/generateDigests.ts',
	'packages/api/src/application/digests/generateDigests.test.ts',
	'packages/api/src/application/digests/generateDigests.postgres.test.ts',
	'packages/api/src/api/digests.ts',
	'packages/api/src/api/digests.test.ts',
	'packages/api/src/domain/sources/refreshPolicy.ts',
	'packages/web/src/lib/digests/state.svelte.ts',
	'packages/web/src/lib/digests/state.test.ts',
	'packages/web/src/lib/components/digests/digest-card.svelte',
	'packages/web/src/lib/components/toggle-switch.svelte',
	'packages/web/src/lib/notifications/rules.ts',
	'packages/web/src/lib/notifications/rules.test.ts',
	'packages/web/src/routes/digests/+page.svelte',
	'scripts/verify.mjs',
	'scripts/verify.test.mjs',
	'tests/ui/digests.spec.ts',
	'tests/ui/fixtures.ts',
]
const sources = {
	'packages/api/src/application/digests/generateDigests.ts':
		"import { build } from '../../domain/digests/digest.js'",
	'packages/api/src/application/digests/generateDigests.test.ts':
		"import { generate } from './generateDigests.js'",
	'packages/api/src/api/digests.ts':
		"import { generate } from '../application/digests/generateDigests.js'",
	'packages/api/src/api/digests.test.ts': "import './digests.js'",
	'packages/web/src/lib/digests/state.svelte.ts':
		"import { x } from './format'",
	'packages/web/src/lib/components/digests/digest-card.svelte':
		"<script>import { s } from '$lib/digests/state.svelte'</script>",
}
const read = (file) => sources[file] ?? ''
const plan = (changed, options) => relatedTests(changed, files, read, options)

test('a component imported through #lib maps to its test at depth 2', () => {
	const aliasFiles = [
		...files,
		'packages/web/src/lib/components/pill.svelte',
		'packages/web/src/lib/components/panel.svelte',
		'packages/web/src/lib/components/panel.test.ts',
	]
	const aliasSources = {
		'packages/web/src/lib/components/panel.svelte':
			"<script>import Pill from '#lib/components/pill.svelte'</script>",
		'packages/web/src/lib/components/panel.test.ts':
			"import { x } from '#lib/components/panel.svelte'",
	}
	const run = (depth) =>
		relatedTests(
			['packages/web/src/lib/components/pill.svelte'],
			aliasFiles,
			(file) => aliasSources[file] ?? '',
			{ depth },
		).web
	assert.deepEqual(run(1), [])
	assert.deepEqual(run(2), ['packages/web/src/lib/components/panel.test.ts'])
})

test('a domain module maps to its sibling test and the tests that import it, within the depth', () => {
	const result = plan(['packages/api/src/domain/digests/digest.ts'], {
		depth: 2,
	})
	assert.deepEqual(result.api, [
		'packages/api/src/application/digests/generateDigests.test.ts',
		'packages/api/src/domain/digests/digest.test.ts',
	])
	assert.deepEqual(result.web, [])
})

test('depth limits how far importers count as related', () => {
	const changed = ['packages/api/src/domain/digests/digest.ts']
	assert.deepEqual(plan(changed, { depth: 1 }).api, [
		'packages/api/src/domain/digests/digest.test.ts',
	])
	assert.deepEqual(plan(changed, { depth: 3 }).api, [
		'packages/api/src/api/digests.test.ts',
		'packages/api/src/application/digests/generateDigests.test.ts',
		'packages/api/src/domain/digests/digest.test.ts',
	])
})

test('an application file brings its PostgreSQL sibling test', () => {
	const result = plan([
		'packages/api/src/application/digests/generateDigests.ts',
	])
	assert.ok(
		result.api.includes(
			'packages/api/src/application/digests/generateDigests.postgres.test.ts',
		),
	)
})

test('a repository or its interface runs the storage scenarios', () => {
	const scenarios = [
		'packages/api/src/test/storage/posts.test.ts',
		'packages/api/src/test/storage/userPosts.test.ts',
	]
	for (const changed of [
		'packages/api/src/infrastructure/posts/postgresPostRepository.ts',
		'packages/api/src/domain/posts/postRepository.ts',
		'packages/api/src/test/storage/storageScenario.ts',
	])
		assert.deepEqual(
			relatedTests([changed], [...files, ...scenarios, changed], read).api,
			scenarios,
			changed,
		)
})

test('the stand-in API runs its comparison with the real one, the session tests and every spec', () => {
	const compared = [
		'packages/api/src/test/webBehaviour/webBehaviour.test.ts',
		'packages/web/src/lib/reader/session.test.ts',
	]
	const changed = plan(['tests/stand-in/server.ts'])
	assert.deepEqual([...changed.api, ...changed.web], compared)
	assert.ok(changed.specs.includes('tests/ui/live-events.spec.ts'))
	assert.ok(changed.specs.includes('tests/ui/topics.spec.ts'))
	const scenario = plan(['packages/api/src/test/webBehaviour/scenarios.ts'])
	assert.deepEqual([...scenario.api, ...scenario.web], compared)
	assert.deepEqual(scenario.specs, [])
})

test('a web state module runs its unit tests and a Svelte file its feature specs', () => {
	const state = plan(['packages/web/src/lib/digests/state.svelte.ts'])
	assert.deepEqual(state.web, ['packages/web/src/lib/digests/state.test.ts'])
	assert.deepEqual(state.specs, ['tests/ui/digests.spec.ts'])
	const card = plan([
		'packages/web/src/lib/components/digests/digest-card.svelte',
	])
	assert.deepEqual(card.specs, ['tests/ui/digests.spec.ts'])
})

test('a shared component maps to the reader specs, a route to its feature', () => {
	assert.ok(
		plan([
			'packages/web/src/lib/components/toggle-switch.svelte',
		]).specs.includes('tests/ui/reader.spec.ts'),
	)
	assert.deepEqual(
		plan(['packages/web/src/routes/digests/+page.svelte']).specs,
		['tests/ui/digests.spec.ts'],
	)
})

test('a tooling script maps to its own test, and a changed test to itself', () => {
	assert.deepEqual(plan(['scripts/verify.mjs']).tooling, [
		'scripts/verify.test.mjs',
	])
	assert.deepEqual(plan(['scripts/verify.test.mjs']).tooling, [
		'scripts/verify.test.mjs',
	])
})

test('a file with no related test is reported, never silently ignored', () => {
	const result = plan(['packages/api/src/domain/sources/refreshPolicy.ts'])
	assert.deepEqual(result.api, [])
	assert.match(
		result.notes.join('\n'),
		/No related test found for .*refreshPolicy/,
	)
})

test('a spec maps to itself and shared fixtures to every spec', () => {
	assert.deepEqual(plan(['tests/ui/digests.spec.ts']).specs, [
		'tests/ui/digests.spec.ts',
	])
	const every = plan(['tests/ui/fixtures.ts']).specs
	assert.equal(every.length, Object.values(featureSpecs).flat().length)
})

test('end-to-end changes plan pnpm test:e2e instead of an empty plan', () => {
	const result = relatedTests(
		['tests/e2e/scenarios.spec.ts'],
		[...files, 'tests/e2e/scenarios.spec.ts'],
		read,
	)
	assert.match(
		result.notes.join(' '),
		/pnpm test:e2e.*TEST_DATABASE_URL.*Docker/,
	)
	assert.doesNotMatch(result.notes.join(' '), /No related test/)
})

test('every Playwright spec belongs to a feature', () => {
	const onDisk = readdirSync(new URL('../tests/ui/', import.meta.url))
		.filter((name) => name.endsWith('.spec.ts'))
		.sort()
	assert.deepEqual(Object.values(featureSpecs).flat().sort(), onDisk)
})

test('features come from the web path', () => {
	assert.equal(
		featureOf('packages/web/src/lib/notifications/state.ts'),
		'notifications',
	)
	assert.equal(
		featureOf('packages/web/src/lib/components/notifications/x.svelte'),
		'notifications',
	)
	assert.equal(
		featureOf('packages/web/src/routes/unsubscribe/+page.svelte'),
		'unsubscribe',
	)
	assert.equal(
		featureOf('packages/web/src/routes/settings/settings-view.svelte'),
		'reader',
	)
	assert.equal(featureOf('packages/api/src/domain/digests/digest.ts'), null)
})

test('other checks follow the decision table', () => {
	const commands = (file) => otherChecks([file]).map((c) => c.command)
	assert.deepEqual(commands('packages/web/src/lib/components/x.svelte'), [
		'pnpm check',
		'pnpm localization:check',
		'pnpm design:check',
	])
	assert.ok(
		commands('packages/web/src/lib/i18n/en.ts').includes(
			'pnpm localization:check',
		),
	)
	assert.ok(
		commands('packages/web/src/routes/+layout.ts').some((c) =>
			c.endsWith('pnpm build'),
		),
	)
	assert.ok(
		commands('packages/api/drizzle/0009_x.sql')[0].includes(
			'digestsNotificationsSchema',
		),
	)
	const e2e = otherChecks(['tests/e2e/scenarios.spec.ts'])
	assert.match(e2e[0].command, /pnpm test:e2e$/)
	assert.match(e2e[0].reason, /TEST_DATABASE_URL and Docker/)
	assert.deepEqual(commands('scripts/verify.mjs'), [])
	assert.deepEqual(commands('docs/agents/workflow.md'), [])
})

test('commands run each package from its own root with relative test paths', () => {
	const runs = runCommands(
		{
			api: ['packages/api/src/a.test.ts'],
			web: ['packages/web/src/lib/b.test.ts'],
			tooling: ['scripts/c.test.mjs'],
			specs: ['tests/ui/digests.spec.ts'],
		},
		{ pattern: 'name', ui: true },
	)
	assert.equal(runs.length, 4)
	assert.deepEqual(runs[0][1].slice(-3), [
		'--test-name-pattern',
		'name',
		'src/a.test.ts',
	])
	assert.ok(runs[1][1].includes('--experimental-strip-types'))
	assert.deepEqual(runs[3][1].slice(-3), [
		'tests/ui/digests.spec.ts',
		'--project=desktop-light',
		'--project=mobile-dark',
	])
	assert.equal(
		runCommands({ api: [], web: [], tooling: [], specs: ['x'] }).length,
		0,
	)
})

test('arguments parse and unknown options fail', () => {
	assert.deepEqual(
		parseArgs(['--list', '-t', 'x', '--base', 'main', 'a/b.ts']),
		{
			files: ['a/b.ts'],
			git: ['--base', 'main'],
			depth: 1,
			list: true,
			pattern: 'x',
		},
	)
	assert.throws(() => parseArgs(['--nope']), /Unknown option/)
	assert.throws(() => parseArgs(['--depth', 'x']), /non-negative/)
})

test('the package scripts expose the mapping', () => {
	const pkg = JSON.parse(
		readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
	)
	assert.match(pkg.scripts['test:related'], /related-tests\.mjs/)
	assert.match(pkg.scripts['test:changed'], /related-tests\.mjs --changed/)
	assert.equal(parseArgs(['--changed']).changed, true)
	assert.throws(() => parseArgs(['--changed', 'a.ts']), /working-tree/)
})

test('the bare #lib import resolves to the lib index', () => {
	const result = relatedTests(
		['packages/web/src/lib/index.js'],
		['packages/web/src/lib/index.js', 'packages/web/src/lib/x.test.ts'],
		(file) => (file.endsWith('x.test.ts') ? "import { a } from '#lib'" : ''),
	)
	assert.deepEqual(result.web, ['packages/web/src/lib/x.test.ts'])
	const ts = relatedTests(
		['packages/web/src/lib/index.ts'],
		['packages/web/src/lib/index.ts', 'packages/web/src/lib/x.test.ts'],
		(file) => (file.endsWith('x.test.ts') ? "import { a } from '#lib'" : ''),
	)
	assert.deepEqual(ts.web, ['packages/web/src/lib/x.test.ts'])
})
