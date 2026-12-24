import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import {
	combineBases,
	parsePushLines,
	plan,
	pushedBranches,
	run,
	skipRequested,
} from './pre-push.mjs'

const ZERO = '0'.repeat(40)
const SHA = 'a'.repeat(40)
const line = (localRef, localSha, remoteRef, remoteSha) =>
	`${localRef} ${localSha} ${remoteRef} ${remoteSha}\n`

function exercise(stdin, files, env = {}) {
	const ran = []
	const log = []
	const status = run(
		{
			stdin,
			env,
			files: () => ({ base: 'BASE', files }),
			exec: (command, context) => {
				ran.push([command, context.full])
				return 0
			},
		},
		(entry) => log.push(entry),
	)
	return { status, ran, log: log.join('\n') }
}
const branch = line('refs/heads/x', SHA, 'refs/heads/x', ZERO)

test('push lines parse, and deletions and tags are not branches', () => {
	const updates = parsePushLines(
		branch +
			line('(delete)', ZERO, 'refs/heads/gone', SHA) +
			line('refs/tags/v1', SHA, 'refs/tags/v1', ZERO),
	)
	assert.equal(updates.length, 3)
	assert.deepEqual(
		pushedBranches(updates).map((u) => u.localRef),
		['refs/heads/x'],
	)
})

test('deleting a branch or pushing only tags verifies nothing and says so', () => {
	for (const stdin of [
		line('(delete)', ZERO, 'refs/heads/gone', SHA),
		line('refs/tags/v1', SHA, 'refs/tags/v1', ZERO),
		'',
	]) {
		const result = exercise(stdin, ['packages/api/src/x.ts'])
		assert.equal(result.status, 0)
		assert.deepEqual(result.ran, [])
		assert.match(result.log, /nothing to verify/)
	}
})

test('with a database URL, code changes run the full verify', () => {
	const result = exercise(branch, ['packages/api/src/x.ts'], {
		TEST_DATABASE_URL: 'postgres://x',
	})
	assert.deepEqual(result.ran, [['verify', true]])
})

test('documentation-only pushes run only the changed-file checks and say what was skipped', () => {
	const result = exercise(branch, ['docs/a.md', 'README.md'], {
		TEST_DATABASE_URL: 'postgres://x',
	})
	assert.deepEqual(result.ran, [['check:changed', false]])
	assert.match(result.log, /SKIPPED check, test, build and test:ui/)
})

test('without a database the DB-free stages run and the skip is printed', () => {
	const result = exercise(branch, ['packages/web/src/lib/a.ts'])
	assert.equal(result.status, 0)
	assert.deepEqual(
		result.ran.map(([command]) => command),
		[
			'check:changed',
			'localization:check',
			'design:check',
			'design:detect',
			'check',
			'test',
			'build',
			'test:ui',
		],
	)
	assert.match(
		result.log,
		/SKIPPED PostgreSQL tests.*TEST_DATABASE_URL is not set/,
	)
	assert.match(result.log, /SKIPPED .*test:smoke.*TEST_DATABASE_URL is not set/)
})

test('API-only changes skip the web stages and name them', () => {
	const { commands, skipped } = plan(['packages/api/src/domain/a.ts'])
	assert.deepEqual(commands, [
		'check:changed',
		'localization:check',
		'check',
		'test',
	])
	assert.match(skipped.join('\n'), /build and test:ui: no web files/)
	assert.match(skipped.join('\n'), /design:check.*no web files/)
})

test('test-only changes check for repeated interface text', () => {
	assert.ok(
		plan(['tests/ui/reader.spec.ts']).commands.includes('localization:check'),
	)
})

test('tooling-only changes run tests but no typecheck', () => {
	const { commands, skipped } = plan(['scripts/verify.mjs'])
	assert.deepEqual(commands, ['check:changed', 'test'])
	assert.match(skipped.join('\n'), /check: no package or test files/)
})

test('migrations without a database block the push instead of passing silently', () => {
	const result = exercise(branch, ['packages/api/drizzle/0009_x.sql'])
	assert.equal(result.status, 1)
	assert.deepEqual(result.ran, [])
	assert.match(result.log, /BLOCKED .*0009_x\.sql.*TEST_DATABASE_URL/)
})

test('storage scenarios without a database block the push: half of them would skip', () => {
	const result = exercise(branch, [
		'packages/api/src/test/storage/posts.test.ts',
	])
	assert.equal(result.status, 1)
	assert.match(result.log, /BLOCKED .*storage\/posts\.test\.ts/)
})

test('a failing check stops the push and names the escape hatch', () => {
	const log = []
	const status = run(
		{
			stdin: branch,
			env: {},
			files: () => ({ base: 'BASE', files: ['scripts/a.mjs'] }),
			exec: (command) => (command === 'test' ? 3 : 0),
		},
		(entry) => log.push(entry),
	)
	assert.equal(status, 3)
	assert.match(log.join('\n'), /pnpm test failed.*SKIP_PRE_PUSH=1/)
})

test('SKIP_PRE_PUSH skips loudly', () => {
	const result = exercise(branch, ['packages/api/src/x.ts'], {
		SKIP_PRE_PUSH: '1',
	})
	assert.equal(result.status, 0)
	assert.deepEqual(result.ran, [])
	assert.match(result.log, /SKIPPED because SKIP_PRE_PUSH is set/)
})

test('only 1 or true skips; 0, false and empty do not', () => {
	for (const value of ['1', 'true', 'TRUE'])
		assert.equal(skipRequested(value), true, value)
	for (const value of ['0', 'false', '', ' ', undefined, 'no'])
		assert.equal(skipRequested(value), false, String(value))
	for (const value of ['0', 'false', '']) {
		const result = exercise(branch, ['packages/api/src/x.ts'], {
			SKIP_PRE_PUSH: value,
		})
		assert.doesNotMatch(result.log, /SKIPPED because/)
		assert.ok(result.ran.length > 0, `SKIP_PRE_PUSH=${value} still verifies`)
	}
	assert.equal(
		exercise(branch, ['packages/api/src/x.ts'], { SKIP_PRE_PUSH: 'true' })
			.status,
		0,
	)
})

test('several pushed refs are verified over the union of their files', () => {
	const other = 'b'.repeat(40)
	const stdin =
		line('refs/heads/a', SHA, 'refs/heads/a', ZERO) +
		line('refs/heads/b', other, 'refs/heads/b', ZERO)
	const ran = []
	const log = []
	const status = run(
		{
			stdin,
			env: {},
			files: (update) =>
				update.localSha === SHA
					? { base: 'BASE', files: ['README.md'] }
					: { base: 'BASE', files: ['packages/web/src/x.svelte'] },
			exec: (command) => (ran.push(command), 0),
		},
		(entry) => log.push(entry),
	)
	assert.equal(status, 0)
	assert.match(log.join('\n'), /2 file\(s\) in the pushed range/)
	// The docs-only first ref must not hide the web change in the second.
	assert.ok(ran.includes('design:check'))
	assert.ok(ran.includes('test:ui'))
})

test('a missing base is announced, not silent', () => {
	const log = []
	run(
		{
			stdin: branch,
			env: {},
			files: () => ({ base: undefined, files: ['packages/api/src/x.ts'] }),
			exec: () => 0,
		},
		(entry) => log.push(entry),
	)
	assert.match(log.join('\n'), /falls back to the working tree/)
	assert.doesNotMatch(exercise(branch, ['scripts/a.mjs']).log, /falls back/)
})

test('the check base covers every pushed ref', () => {
	assert.equal(combineBases(['A', 'A']), 'A')
	assert.equal(
		combineBases(['A', 'B'], () => 'ROOT'),
		'ROOT',
	)
	assert.equal(
		combineBases(['A', undefined], () => 'ROOT'),
		undefined,
	)
	assert.equal(combineBases([]), undefined)
})

test('the installed pre-push hook gates real pushes, and git push --no-verify bypasses it', () => {
	const root = mkdtempSync(join(tmpdir(), 'reader pre-push '))
	const work = join(root, 'work')
	const remote = join(root, 'remote.git')
	const git = (cwd, ...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		}).trim()
	try {
		mkdirSync(work)
		git(root, 'init', '--bare', '-b', 'main', remote)
		git(work, 'init', '-b', 'main')
		git(work, 'config', 'user.name', 'Pre-push test')
		git(work, 'config', 'user.email', 'prepush@local.test')
		git(work, 'config', 'commit.gpgsign', 'false')
		git(work, 'remote', 'add', 'origin', remote)
		git(work, 'commit', '--allow-empty', '-m', 'baseline')
		git(work, 'push', 'origin', 'main')
		git(work, 'switch', '-c', 'feat/gate')
		mkdirSync(join(work, 'scripts'))
		for (const name of ['pre-push.mjs', 'branch-guard.mjs', 'setup-env.mjs'])
			copyFileSync(resolve('scripts', name), join(work, 'scripts', name))
		execFileSync(process.execPath, [resolve('scripts/install-hooks.mjs')], {
			cwd: work,
			stdio: 'pipe',
		})
		// A stub pnpm that fails every command, so a real gate run is observable.
		const bin = join(root, 'bin')
		mkdirSync(bin)
		writeFileSync(
			join(bin, 'pnpm'),
			'#!/bin/sh\necho "stub pnpm $*" >&2\nexit 7\n',
			{
				mode: 0o755,
			},
		)
		const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
		delete env.SKIP_PRE_PUSH
		delete env.TEST_DATABASE_URL
		writeFileSync(join(work, 'scripts', 'tool.mjs'), 'export {}\n')
		git(work, 'add', 'scripts')
		git(work, 'commit', '-m', 'tooling change', '--no-verify')
		const push = (...args) =>
			spawnSync('git', ['push', ...args], { cwd: work, encoding: 'utf8', env })

		const gated = push('origin', 'feat/gate')
		assert.notEqual(gated.status, 0)
		assert.match(gated.stderr, /stub pnpm check:changed/)

		assert.equal(push('--no-verify', 'origin', 'feat/gate').status, 0)

		git(work, 'commit', '--allow-empty', '-m', 'again', '--no-verify')
		const skipped = spawnSync('git', ['push', 'origin', 'feat/gate'], {
			cwd: work,
			encoding: 'utf8',
			env: { ...env, SKIP_PRE_PUSH: '1' },
		})
		assert.equal(skipped.status, 0)
		assert.match(skipped.stderr, /SKIPPED because SKIP_PRE_PUSH/)

		const deleted = push('origin', '--delete', 'feat/gate')
		assert.equal(deleted.status, 0)
		assert.match(deleted.stderr, /nothing to verify/)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})

test('checks the gate runs from a linked worktree cannot touch the real repository', () => {
	const root = mkdtempSync(join(tmpdir(), 'reader pre-push worktree '))
	const work = join(root, 'work')
	const linked = join(root, 'linked')
	const remote = join(root, 'remote.git')
	const git = (cwd, ...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		}).trim()
	try {
		mkdirSync(work)
		git(root, 'init', '--bare', '-b', 'main', remote)
		git(work, 'init', '-b', 'main')
		git(work, 'config', 'user.name', 'Pre-push test')
		git(work, 'config', 'user.email', 'prepush@local.test')
		git(work, 'config', 'commit.gpgsign', 'false')
		git(work, 'remote', 'add', 'origin', remote)
		mkdirSync(join(work, 'scripts'))
		for (const name of ['pre-push.mjs', 'branch-guard.mjs', 'setup-env.mjs'])
			copyFileSync(resolve('scripts', name), join(work, 'scripts', name))
		git(work, 'add', 'scripts')
		git(work, 'commit', '-m', 'baseline', '--no-verify')
		git(work, 'push', 'origin', 'main')
		execFileSync(process.execPath, [resolve('scripts/install-hooks.mjs')], {
			cwd: work,
			stdio: 'pipe',
		})
		// Git sets GIT_DIR for hooks run from a linked worktree, as in every Orca workspace.
		git(work, 'worktree', 'add', '-b', 'feat/linked', linked)
		// A stub pnpm that does what the script tests do: git work in a scratch directory.
		const bin = join(root, 'bin')
		const scratch = join(root, 'scratch')
		mkdirSync(bin)
		mkdirSync(scratch)
		writeFileSync(
			join(bin, 'pnpm'),
			`#!/bin/sh\necho "stub pnpm $*" >&2\ncd '${scratch}' && git init -q && git config user.name Fixture\n`,
			{ mode: 0o755 },
		)
		const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
		delete env.SKIP_PRE_PUSH
		delete env.TEST_DATABASE_URL
		writeFileSync(join(linked, 'scripts', 'tool.mjs'), 'export {}\n')
		git(linked, 'add', 'scripts')
		git(linked, 'commit', '-m', 'tooling change', '--no-verify')

		const pushed = spawnSync('git', ['push', 'origin', 'feat/linked'], {
			cwd: linked,
			encoding: 'utf8',
			env,
		})
		assert.match(pushed.stderr, /stub pnpm check:changed/)
		assert.equal(pushed.status, 0, pushed.stderr)
		assert.equal(git(work, 'config', '--get', 'user.name'), 'Pre-push test')
		assert.equal(git(scratch, 'config', '--get', 'user.name'), 'Fixture')
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})
