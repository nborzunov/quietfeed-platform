import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { changedFiles } from './changed-files.mjs'

/**
 * Maps changed files to the narrowest checks that cover them, so agents run the
 * tests for the feature they touched instead of `pnpm verify`.
 *
 *   pnpm test:related <file...>   run the unit tests related to those files
 *   pnpm test:changed             the same for the working-tree changes (--changed)
 *
 * Flags: --list (print the plan, run nothing), --ui (also run the related
 * Playwright specs on two projects), --base <ref>, --staged, --depth <n>
 * (how many importer hops count as related, default 1: tests that import the file directly), -t <name pattern>.
 */

const SOURCE = /\.(ts|js|mjs|svelte)$/
const ROOTS = ['packages/api/src/', 'packages/web/src/', 'scripts/', 'tests/']

/** Playwright specs by feature. `tests/ui/*.spec.ts` must all appear here (a test enforces it). */
export const featureSpecs = {
	reader: [
		'reader.spec.ts',
		'reader-flow.spec.ts',
		'media-players.spec.ts',
		'episode-player.spec.ts',
		'full-article.spec.ts',
		'post-lengths.spec.ts',
		'media-progress.spec.ts',
		'cursor.spec.ts',
		'errors.spec.ts',
		'live.spec.ts',
		'live-events.spec.ts',
		'motion.spec.ts',
		'tooltips.spec.ts',
		'layout.spec.ts',
		'feedback.spec.ts',
		'paste.spec.ts',
		'post-links.spec.ts',
		'reading-settings.spec.ts',
		'feed-discovery.spec.ts',
		'opml-import.spec.ts',
		'muting.spec.ts',
		'short-posts.spec.ts',
		// The guard on the mocks every spec uses.
		'mock-contracts.spec.ts',
	],
	digests: ['digests.spec.ts'],
	notifications: ['notifications.spec.ts', 'notification-feed.spec.ts'],
	push: ['push.spec.ts', 'push-worker.spec.ts'],
	unsubscribe: ['unsubscribe.spec.ts'],
	legal: ['legal.spec.ts'],
	onboarding: ['onboarding.spec.ts'],
	search: ['search.spec.ts'],
	security: ['security-headers.spec.ts'],
	shortcuts: ['shortcuts.spec.ts'],
	topics: ['topics.spec.ts'],
}
/** Web directories, routes and API features that share another feature's specs. */
const featureAlias = {
	posts: 'reader',
	'service-worker': 'push',
	settings: 'reader',
	privacy: 'legal',
	terms: 'legal',
	help: 'onboarding',
	'sign-in': 'reader',
	account: 'reader',
	auth: 'reader',
	realtime: 'reader',
	components: 'reader',
}
/** A change to a repository, or to its interface, runs every storage scenario. */
const STORAGE_SCENARIOS = 'packages/api/src/test/storage/'
const isStorage = (file) =>
	file.startsWith(STORAGE_SCENARIOS) ||
	/^packages\/api\/src\/infrastructure\/.+\/postgres\w+Repository\.ts$/.test(
		file,
	) ||
	/^packages\/api\/src\/domain\/.+Repository\.ts$/.test(file)
/** A change to the web suites' stand-in API, or to what it is compared with. */
const WEB_BEHAVIOUR = 'packages/api/src/test/webBehaviour/'
const STAND_IN_TESTS = [
	`${WEB_BEHAVIOUR}webBehaviour.test.ts`,
	'packages/web/src/lib/reader/session.test.ts',
]
/** The UI projects a related run uses: one light desktop, one dark mobile. */
export const uiProjects = ['desktop-light', 'mobile-dark']

/**
 * The web package's `imports` map (`#lib/*` -> `./src/lib/*`), read from
 * package.json so the graph follows what the code actually imports.
 */
function webImportAliases() {
	const aliases = [['$lib/', 'packages/web/src/lib/']]
	const exact = new Map()
	try {
		const pkg = JSON.parse(
			readFileSync(
				new URL('../packages/web/package.json', import.meta.url),
				'utf8',
			),
		)
		for (const [key, value] of Object.entries(pkg.imports ?? {})) {
			if (typeof value !== 'string') continue
			if (!key.includes('*')) {
				exact.set(key, toPosix(path.posix.join('packages/web', value)))
				continue
			}
			if (!key.endsWith('/*') || !value.endsWith('/*')) continue
			aliases.push([
				key.slice(0, -1),
				toPosix(path.posix.join('packages/web', value.slice(0, -1))),
			])
		}
	} catch {
		aliases.push(['#lib/', 'packages/web/src/lib/'])
		exact.set('#lib', 'packages/web/src/lib/index.js')
	}
	return { aliases, exact }
}
const { aliases, exact: exactAliases } = webImportAliases()

function toPosix(file) {
	return file.split(path.sep).join('/')
}

export function isTest(file) {
	return /\.test\.(ts|mjs)$/.test(file)
}

/** Which test runner owns a test file. */
export function runnerOf(file) {
	if (!isTest(file)) return null
	if (file.startsWith('packages/api/')) return 'api'
	if (file.startsWith('packages/web/')) return 'web'
	if (/^scripts\/[^/]+\.test\.mjs$/.test(file)) return 'tooling'
	return null
}

/** The web feature a changed file belongs to, or null. */
export function featureOf(file) {
	const match =
		/^packages\/web\/src\/(?:lib\/components|lib|routes)\/([^/]+)\/.+/.exec(
			file,
		)
	if (match) {
		const name = featureAlias[match[1]] ?? match[1]
		return featureSpecs[name] ? name : null
	}
	if (
		/^packages\/web\/src\/(lib\/[^/]+\.(svelte|ts)|routes\/[^/]+)$/.test(file)
	)
		return 'reader'
	if (/^packages\/web\/src\/lib\/components\/[^/]+\.svelte$/.test(file))
		return 'reader'
	return null
}

function resolveImport(from, specifier, files) {
	let base
	const alias = aliases.find(([prefix]) => specifier.startsWith(prefix))
	if (alias) base = alias[1] + specifier.slice(alias[0].length)
	else if (exactAliases.has(specifier)) base = exactAliases.get(specifier)
	else if (specifier.startsWith('.'))
		base = toPosix(path.posix.join(path.posix.dirname(from), specifier))
	else return null
	const stem = base.replace(/\.(js|mjs)$/, '')
	for (const candidate of [
		base,
		stem + '.ts',
		base + '.ts',
		base + '.svelte',
		base + '.svelte.ts',
		base + '/index.ts',
		stem + '.svelte.ts',
	])
		if (files.has(candidate)) return candidate
	return null
}

/** Reverse import graph: file -> files that import it directly. */
export function importers(files, read) {
	const known = new Set(files)
	const reverse = new Map()
	for (const file of files) {
		if (!SOURCE.test(file)) continue
		const text = read(file)
		for (const match of text.matchAll(
			/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g,
		)) {
			const target = resolveImport(file, match[1], known)
			if (!target || target === file) continue
			if (!reverse.has(target)) reverse.set(target, new Set())
			reverse.get(target).add(file)
		}
	}
	return reverse
}

function siblingTests(file, files) {
	const dir = path.posix.dirname(file)
	const name = path.posix.basename(file)
	const stems = new Set()
	const stem = name.replace(/\.(ts|mjs|svelte)$/, '')
	stems.add(stem)
	stems.add(stem.replace(/\.svelte$/, ''))
	const found = []
	for (const s of stems)
		for (const suffix of ['test.ts', 'postgres.test.ts', 'test.mjs']) {
			const candidate = `${dir}/${s}.${suffix}`
			if (files.has(candidate) && candidate !== file) found.push(candidate)
		}
	return found
}

/**
 * Plan the narrowest unit tests and Playwright specs for `changed` files.
 * `files` is every tracked file; `read(file)` returns its text.
 */
export function relatedTests(changed, files, read, { depth = 1 } = {}) {
	const all = new Set(files)
	const reverse = importers(files, read)
	const tests = new Set()
	const specs = new Set()
	const notes = []
	const uncovered = []

	for (const file of changed) {
		if (file.startsWith('tests/e2e/')) {
			notes.push(
				`${file} is an end-to-end test: run pnpm test:e2e (needs TEST_DATABASE_URL and Docker).`,
			)
			continue
		}
		if (file.startsWith('tests/ui/') && file.endsWith('.spec.ts')) {
			specs.add(file)
			continue
		}
		const standIn = file.startsWith('tests/stand-in/')
		if (standIn || file.startsWith(WEB_BEHAVIOUR))
			for (const test of STAND_IN_TESTS) tests.add(test)
		if (standIn || file.startsWith('tests/ui/')) {
			for (const list of Object.values(featureSpecs))
				for (const spec of list) specs.add(`tests/ui/${spec}`)
			notes.push(`${file} is shared by every spec, so all specs are related.`)
			continue
		}
		if (!SOURCE.test(file) || !ROOTS.some((root) => file.startsWith(root)))
			continue
		const found = new Set()
		if (isTest(file)) found.add(file)
		else if (isStorage(file))
			for (const test of files)
				if (test.startsWith(STORAGE_SCENARIOS) && isTest(test)) found.add(test)
		for (const test of siblingTests(file, all)) found.add(test)
		let frontier = [file]
		const seen = new Set([file])
		for (let hop = 0; hop < depth; hop++) {
			const next = []
			for (const current of frontier)
				for (const importer of reverse.get(current) ?? []) {
					if (seen.has(importer)) continue
					seen.add(importer)
					if (isTest(importer)) found.add(importer)
					else next.push(importer)
				}
			frontier = next
		}
		for (const test of found) if (runnerOf(test)) tests.add(test)
		const feature = featureOf(file)
		if (feature)
			for (const spec of featureSpecs[feature]) specs.add(`tests/ui/${spec}`)
		if (!found.size && !feature && !file.startsWith('tests/'))
			uncovered.push(file)
	}
	for (const file of uncovered)
		notes.push(`No related test found for ${file}; rely on pnpm check.`)

	const byRunner = { api: [], web: [], tooling: [] }
	for (const test of [...tests].sort()) byRunner[runnerOf(test)].push(test)
	return { ...byRunner, specs: [...specs].sort(), notes }
}

/** The non-test checks the changed files call for, as `[command, reason]`. */
export function otherChecks(changed) {
	const out = new Map()
	const add = (command, reason) => {
		if (!out.has(command)) out.set(command, reason)
	}
	for (const file of changed) {
		const web = file.startsWith('packages/web/')
		const tsLike =
			/\.(ts|svelte)$/.test(file) &&
			(file.startsWith('packages/') || file.startsWith('tests/'))
		if (file.startsWith('tests/e2e/'))
			add(
				'TEST_DATABASE_URL=<disposable db> pnpm test:e2e',
				`${file} is an end-to-end test; it needs TEST_DATABASE_URL and Docker`,
			)
		if (tsLike) add('pnpm check', `${file} is TypeScript or Svelte`)
		if (
			/^packages\/(?:web|api)\/src\/.*\.(?:svelte|ts|css|html)$/.test(file) ||
			/^tests\/.*\.ts$/.test(file)
		)
			add(
				'pnpm localization:check',
				`${file} may carry text for readers, or repeat it in a test`,
			)
		if (web && (/\.(svelte|css)$/.test(file) || file === 'design-policy.json'))
			add('pnpm design:check', `${file} is a style or component`)
		if (
			/^packages\/web\/src\/routes\/.*\+[^/]+$/.test(file) ||
			/^packages\/web\/(svelte|vite)\.config\./.test(file) ||
			file === 'packages/web/package.json' ||
			file === 'package.json' ||
			file === 'pnpm-lock.yaml'
		)
			add(
				'DATABASE_URL=postgres://fixture:fixture@127.0.0.1:1/unused pnpm build',
				`${file} is build config, a route or an adapter`,
			)
		if (
			file.startsWith('packages/api/drizzle/') ||
			file === 'packages/api/src/infrastructure/db/schema.ts'
		)
			add(
				'TEST_DATABASE_URL=<disposable db> pnpm --filter api exec node --import tsx --test src/infrastructure/db/digestsNotificationsSchema.test.ts',
				`${file} is a migration or schema`,
			)
	}
	return [...out].map(([command, reason]) => ({ command, reason }))
}

function trackedFiles() {
	return execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
	})
		.split('\0')
		.filter(Boolean)
}

export function runCommands(plan, { pattern, ui } = {}) {
	const patternArgs = pattern ? ['--test-name-pattern', pattern] : []
	const strip = (prefix) => (file) => file.slice(prefix.length)
	const runs = []
	if (plan.api.length)
		runs.push([
			'pnpm',
			[
				'--filter',
				'api',
				'exec',
				'node',
				'--import',
				'tsx',
				'--test',
				// Starts a disposable PostgreSQL and Redis, unless their addresses are set.
				'--test-global-setup=src/test/support/testServers.ts',
				...patternArgs,
				...plan.api.map(strip('packages/api/')),
			],
		])
	if (plan.web.length)
		runs.push([
			'pnpm',
			[
				'--filter',
				'web',
				'exec',
				'node',
				'--experimental-strip-types',
				'--test',
				...patternArgs,
				...plan.web.map(strip('packages/web/')),
			],
		])
	if (plan.tooling.length)
		runs.push([process.execPath, ['--test', ...patternArgs, ...plan.tooling]])
	if (ui && plan.specs.length)
		runs.push([
			'pnpm',
			[
				'exec',
				'playwright',
				'test',
				...plan.specs,
				...uiProjects.map((project) => `--project=${project}`),
			],
		])
	return runs
}

export function parseArgs(argv) {
	const options = { files: [], git: [], depth: 1 }
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (arg === '--list') options.list = true
		else if (arg === '--changed') options.changed = true
		else if (arg === '--ui') options.ui = true
		else if (arg === '--staged') options.git.push(arg)
		else if (arg === '--base') options.git.push(arg, argv[++i])
		else if (arg === '--depth') options.depth = Number(argv[++i])
		else if (arg === '-t' || arg === '--test-name-pattern')
			options.pattern = argv[++i]
		else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}.`)
		else options.files.push(toPosix(path.normalize(arg)))
	}
	if (options.changed && options.files.length)
		throw new Error('--changed takes the working-tree changes, not file names.')
	if (!Number.isInteger(options.depth) || options.depth < 0)
		throw new Error('--depth needs a non-negative integer.')
	return options
}

function main(argv) {
	const options = parseArgs(argv)
	const changed = options.files.length
		? options.files
		: changedFiles(options.git)
	if (!changed.length) {
		console.log('No changed files, nothing to check.')
		return 0
	}
	const files = trackedFiles()
	const plan = relatedTests(
		changed,
		files,
		(file) => (existsSync(file) ? readFileSync(file, 'utf8') : ''),
		{ depth: options.depth },
	)
	const report = (label, list) =>
		list.length &&
		console.log(`${label}:\n${list.map((f) => `  ${f}`).join('\n')}`)
	report('API tests', plan.api)
	report('Web tests', plan.web)
	report('Tooling tests', plan.tooling)
	report('Playwright specs (use one or two projects)', plan.specs)
	plan.notes.forEach((note) => console.log(`note: ${note}`))
	const others = otherChecks(changed)
	if (others.length) {
		console.log('Also run, if relevant to what you changed:')
		for (const { command, reason } of others)
			console.log(`  ${command}   (${reason})`)
	}
	if (plan.specs.length && !options.ui)
		console.log(
			`Browser: pnpm exec playwright test ${plan.specs.join(' ')} ${uiProjects.map((p) => `--project=${p}`).join(' ')}   (or rerun with --ui)`,
		)
	if (options.list) return 0
	let status = 0
	for (const [command, args] of runCommands(plan, options)) {
		const result = spawnSync(command, args, { stdio: 'inherit' })
		if (result.error) throw result.error
		if (result.status !== 0) status = result.status ?? 1
	}
	if (!runCommands(plan, options).length)
		console.log('No unit tests are related to these files.')
	return status
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		process.exitCode = main(process.argv.slice(2))
	} catch (error) {
		console.error(error.message)
		process.exitCode = 1
	}
}
