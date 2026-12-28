import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Pre-push gate: the quick checks for what is pushed, so a mistake shows before
 * CI starts. The full suites run in CI on the pull request, not here.
 *
 * - Formatting, Svelte, localization, design and types, as far as the pushed
 *   files need them, then the unit tests related to those files.
 * - Documentation-only pushes run only the changed-file checks.
 * - Deleting a branch or pushing only tags runs nothing.
 * - SKIP_PRE_PUSH=1 (or true; `git push --no-verify`) is the emergency escape
 *   hatch. 0, false and an empty value do not skip.
 * - Several pushed refs are verified together: the changed files are the union.
 */

const ZERO = /^0+$/
const FIXTURE_DATABASE_URL = 'postgres://fixture:fixture@127.0.0.1:1/unused'

/** Parse the `<local ref> <local sha> <remote ref> <remote sha>` lines Git sends. */
export function parsePushLines(text) {
	return text
		.split('\n')
		.map((line) => line.trim().split(/\s+/))
		.filter((parts) => parts.length === 4)
		.map(([localRef, localSha, remoteRef, remoteSha]) => ({
			localRef,
			localSha,
			remoteRef,
			remoteSha,
		}))
}

/** Pushes that carry code: not a deletion and not a tag. */
export function pushedBranches(updates) {
	return updates.filter(
		(update) =>
			!ZERO.test(update.localSha) && !update.localRef.startsWith('refs/tags/'),
	)
}

const docsOnly = (file) =>
	/\.md$/.test(file) || file.startsWith('docs/') || file === '.gitignore'

/**
 * What the pushed files need. `commands` are pnpm scripts in run order,
 * `skipped` explains what does not run here.
 */
export function plan(files) {
	const commands = []
	const skipped = []
	const code = files.filter((file) => !docsOnly(file))
	if (!files.length) {
		skipped.push('Nothing changed in the pushed range.')
		return { commands, skipped }
	}
	if (!code.length) {
		commands.push('check:changed')
		skipped.push(
			'check and tests: only documentation changed in the pushed range.',
		)
		return { commands, skipped }
	}

	const web = code.some(
		(file) =>
			file.startsWith('packages/web/') ||
			file.startsWith('tests/ui/') ||
			file === 'design-policy.json' ||
			file === 'playwright.config.ts' ||
			file === 'package.json' ||
			file === 'pnpm-lock.yaml',
	)
	const packages = code.some(
		(file) =>
			file.startsWith('packages/') ||
			file.startsWith('tests/') ||
			file === 'package.json' ||
			file === 'pnpm-lock.yaml' ||
			file.startsWith('tsconfig'),
	)
	commands.push('check:changed')
	const text = code.some(
		(file) =>
			/^packages\/(?:web|api)\/src\//.test(file) ||
			file.startsWith('tests/') ||
			file === 'localization-policy.json' ||
			file.startsWith('scripts/localization-'),
	)
	if (text) commands.push('localization:check')
	else
		skipped.push(
			'localization:check: no web, API or test source in the pushed range.',
		)
	if (web) commands.push('design:check', 'design:detect')
	else
		skipped.push(
			'design:check, design:detect: no web files in the pushed range.',
		)
	if (packages) commands.push('check')
	else skipped.push('check: no package or test files in the pushed range.')
	commands.push('test:related')
	skipped.push(
		'full test suites, build and browser tests: CI runs them on the pull request.',
	)
	return { commands, skipped }
}

const git = (args) =>
	execFileSync('git', args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	})
		.split('\n')
		.filter(Boolean)

function tryGit(args) {
	try {
		return git(args)
	} catch {
		return null
	}
}

/** Files changed by one pushed ref, relative to what the remote already has. */
export function pushedFiles(update) {
	let base = ZERO.test(update.remoteSha) ? null : update.remoteSha
	// A remote commit that is not local (rewritten history) cannot be a base.
	if (base && tryGit(['cat-file', '-e', `${base}^{commit}`]) === null)
		base = null
	if (!base)
		for (const trunk of ['origin/main', 'main', 'origin/master', 'master']) {
			const found = tryGit(['merge-base', trunk, update.localSha])
			if (found?.[0]) {
				base = found[0]
				break
			}
		}
	const range = base ? [`${base}..${update.localSha}`] : [update.localSha]
	return {
		base,
		files: base
			? git(['diff', '--name-only', '--diff-filter=ACMRD', ...range])
			: git(['ls-tree', '-r', '--name-only', update.localSha]),
	}
}

/** Only an explicit 1 or true skips; 0, false and empty do not. */
export function skipRequested(value) {
	return ['1', 'true'].includes(
		String(value ?? '')
			.trim()
			.toLowerCase(),
	)
}

/**
 * One base for `check:changed` across every pushed ref: the shared one, or the
 * common ancestor of all of them, so no ref's files fall outside the range.
 */
export function combineBases(bases, mergeBase = commonAncestor) {
	const distinct = [...new Set(bases)]
	if (!distinct.length || distinct.some((base) => !base)) return undefined
	if (distinct.length === 1) return distinct[0]
	return mergeBase(distinct) ?? undefined
}

function commonAncestor(bases) {
	return tryGit(['merge-base', '--octopus', ...bases])?.[0]
}

export function run(
	{ stdin, env = process.env, files = pushedFiles, exec = defaultExec } = {},
	log = (line) => console.error(line),
) {
	if (skipRequested(env.SKIP_PRE_PUSH)) {
		log(
			'pre-push: SKIPPED because SKIP_PRE_PUSH is set. Nothing was checked; CI will run everything.',
		)
		return 0
	}
	const updates = pushedBranches(parsePushLines(stdin))
	if (!updates.length) {
		log(
			'pre-push: no branch is being pushed (deletion or tags only), nothing to verify.',
		)
		return 0
	}
	const seen = new Set()
	const bases = []
	for (const update of updates) {
		const result = files(update)
		bases.push(result.base)
		for (const file of result.files) seen.add(file)
	}
	const base = combineBases(bases)
	if (!base)
		log(
			'pre-push: no common base for the pushed refs, so the changed-file check falls back to the working tree.',
		)
	const decision = plan([...seen])
	log(`pre-push: ${seen.size} file(s) in the pushed range.`)
	for (const reason of decision.skipped) log(`pre-push: SKIPPED ${reason}`)
	for (const command of decision.commands) {
		log(`pre-push: pnpm ${command}`)
		const status = exec(command, { base, files: [...seen], env })
		if (status !== 0) {
			log(
				`pre-push: pnpm ${command} failed. Fix it and push again; SKIP_PRE_PUSH=1 or git push --no-verify skips this gate in an emergency.`,
			)
			return status
		}
	}
	return 0
}

/**
 * Git sets GIT_DIR for hooks run from a linked worktree. Checks inherit the
 * hook's environment, so without this the git commands that script tests run
 * in scratch directories write config, branches and commits to this
 * repository. Dropping Git's repository-locating variables makes every git
 * call find its repository from its own working directory.
 */
function withoutRepositoryEnv(env) {
	const local = new Set(
		execFileSync('git', ['rev-parse', '--local-env-vars'], {
			encoding: 'utf8',
		}).split('\n'),
	)
	return Object.fromEntries(
		Object.entries(env).filter(([name]) => !local.has(name)),
	)
}

function defaultExec(command, { base, files, env }) {
	// A deleted file has no tests to run.
	const args =
		command === 'test:related' ? files.filter((file) => existsSync(file)) : []
	if (command === 'test:related' && !args.length) return 0
	const result = spawnSync('pnpm', [command, ...args], {
		stdio: ['ignore', 'inherit', 'inherit'],
		env: {
			...withoutRepositoryEnv(env),
			// check:changed compares the pushed range, not the working tree.
			...(base && !env.CHECK_BASE ? { CHECK_BASE: base } : {}),
			DATABASE_URL:
				env.DATABASE_URL || env.TEST_DATABASE_URL || FIXTURE_DATABASE_URL,
		},
	})
	if (result.error) throw result.error
	return result.status ?? 1
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	process.exitCode = run({ stdin: readFileSync(0, 'utf8') })
}
