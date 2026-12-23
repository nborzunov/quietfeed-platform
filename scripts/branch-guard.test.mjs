import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	copyFileSync,
	symlinkSync,
	writeFileSync,
	rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const installer = resolve('scripts/install-hooks.mjs')
function repository(run) {
	const cwd = mkdtempSync(join(tmpdir(), 'reader guard '))
	const git = (...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		}).trim()
	try {
		git('init', '-b', 'main')
		git('config', 'user.name', 'Branch guard test')
		git('config', 'user.email', 'guard@local.test')
		git('config', 'commit.gpgsign', 'false')
		git('config', 'core.hooksPath', '.git/hooks')
		git('commit', '--allow-empty', '-m', 'baseline')
		git('config', '--unset', 'core.hooksPath')
		run(cwd, git)
	} finally {
		rmSync(cwd, { recursive: true, force: true })
	}
}
function blocked(cwd) {
	const result = spawnSync(
		'git',
		['commit', '--allow-empty', '-m', 'blocked'],
		{ cwd, encoding: 'utf8' },
	)
	assert.notEqual(result.status, 0)
	assert.match(result.stderr, /Create a feature branch first/)
}

test('actual installation survives switching branches and protects other worktrees', () =>
	repository((cwd, git) => {
		git('switch', '-c', 'feat/guard-test')
		writeFileSync(join(cwd, '.env'), 'WORKTREE_TEST=local-only\n')
		execFileSync(process.execPath, [installer], { cwd })
		git('commit', '--allow-empty', '-m', 'feature allowed')
		git('switch', 'main')
		blocked(cwd)
		git('switch', '-c', 'master')
		blocked(cwd)
		git('switch', 'feat/guard-test')
		const other = join(cwd, 'other-worktree')
		git('worktree', 'add', other, 'main')
		assert.equal(
			readFileSync(join(other, '.env'), 'utf8'),
			'WORKTREE_TEST=local-only\n',
		)
		blocked(other)
		assert.equal(git('log', '-1', '--format=%s'), 'feature allowed')
	}))

test('installer preserves active default hooks', () =>
	repository((cwd, git) => {
		const path = join(cwd, '.git/hooks/commit-msg')
		writeFileSync(path, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
		const result = spawnSync(process.execPath, [installer], {
			cwd,
			encoding: 'utf8',
		})
		assert.equal(result.status, 0)
		assert.match(result.stderr, /Existing hooks preserved/)
		assert.equal(
			spawnSync('git', ['config', '--get', 'core.hooksPath'], { cwd }).status,
			1,
		)
	}))

test('installer preserves a custom hook path', () =>
	repository((cwd, git) => {
		mkdirSync(join(cwd, 'custom-hooks'))
		git('config', 'core.hooksPath', 'custom-hooks')
		execFileSync(process.execPath, [installer], { cwd, stdio: 'pipe' })
		assert.equal(git('config', '--get', 'core.hooksPath'), 'custom-hooks')
	}))

test('installer repairs a missing configured hook directory without replacing an existing custom path', () =>
	repository((cwd, git) => {
		git('switch', '-c', 'feat/localization-hooks')
		git('config', 'core.hooksPath', join(cwd, 'removed-repository', 'hooks'))
		execFileSync(process.execPath, [installer], { cwd })
		assert.equal(
			realpathSync(git('config', '--get', 'core.hooksPath')),
			realpathSync(join(cwd, '.git', 'reader-hooks')),
		)
		git('commit', '--allow-empty', '-m', 'repaired hooks')
	}))

test('installer migrates a stale generated checkout hook but preserves custom checkout code', () =>
	repository((cwd, git) => {
		const hooks = join(cwd, '.git/reader-hooks')
		mkdirSync(hooks)
		writeFileSync(join(hooks, '.reader-guard'), 'Reader feature-branch guard\n')
		writeFileSync(
			join(hooks, 'post-checkout'),
			"#!/bin/sh\nexec node '/removed-repository/.git/reader-hooks/setup-env.mjs'\n",
		)
		git('config', 'core.hooksPath', hooks)
		execFileSync(process.execPath, [installer], { cwd })
		assert.equal(
			readFileSync(join(hooks, 'post-checkout'), 'utf8'),
			`#!/bin/sh\nexec node '${realpathSync(hooks)}/setup-env.mjs'\n`,
		)
		const custom = '#!/bin/sh\n# User-owned custom checkout setup\nexit 0\n'
		writeFileSync(join(hooks, 'post-checkout'), custom)
		execFileSync(process.execPath, [installer], { cwd, stdio: 'pipe' })
		assert.equal(readFileSync(join(hooks, 'post-checkout'), 'utf8'), custom)
	}))

test('installed precommit runs the real checker against staged frontend contents', () =>
	repository((cwd, git) => {
		git('switch', '-c', 'feat/real-localization-check')
		mkdirSync(join(cwd, 'scripts'))
		mkdirSync(join(cwd, 'packages/web/src/routes'), { recursive: true })
		writeFileSync(join(cwd, 'packages/web/package.json'), '{}')
		symlinkSync(
			resolve('packages/web/node_modules'),
			join(cwd, 'packages/web/node_modules'),
			'dir',
		)
		for (const file of [
			'localization-check.mjs',
			'localization-repeats.mjs',
			'localization-trace.mjs',
		])
			copyFileSync(resolve('scripts', file), join(cwd, 'scripts', file))
		const view = join(cwd, 'packages/web/src/routes/+page.svelte')
		writeFileSync(view, '<p>Inline text</p>')
		git(
			'add',
			'scripts/localization-check.mjs',
			'scripts/localization-repeats.mjs',
			'scripts/localization-trace.mjs',
			'packages/web/package.json',
			'packages/web/src/routes/+page.svelte',
		)
		execFileSync(process.execPath, [installer], { cwd })
		writeFileSync(view, '<p>{messages.title}</p>')
		const rejected = spawnSync(
			'git',
			['commit', '-m', 'inline staged frontend'],
			{ cwd, encoding: 'utf8' },
		)
		assert.notEqual(rejected.status, 0)
		assert.match(rejected.stderr, /inline-text/)
		git('add', 'packages/web/src/routes/+page.svelte')
		writeFileSync(view, '<p>Inline text</p>')
		git('commit', '-m', 'localized staged frontend')
		// Reinstallation must retain enforcement, not regress to the branch-only hook.
		execFileSync(process.execPath, [installer], { cwd })
		git('add', view)
		const afterReinstall = spawnSync('git', ['commit', '-m', 'reject again'], {
			cwd,
			encoding: 'utf8',
		})
		assert.notEqual(afterReinstall.status, 0)
		assert.match(afterReinstall.stderr, /inline-text/)
		// Deleting only the working copy must not skip a checker still in the index.
		rmSync(join(cwd, 'scripts/localization-check.mjs'))
		const missingChecker = spawnSync(
			'git',
			['commit', '-m', 'must not bypass missing checker'],
			{ cwd, encoding: 'utf8' },
		)
		assert.notEqual(missingChecker.status, 0)
		assert.match(
			missingChecker.stderr,
			/Localization checker is missing from the working tree/,
		)
		// A staged deletion must not disable enforcement on an already-guarded branch either.
		git('add', '-u', 'scripts/localization-check.mjs')
		const deletedChecker = spawnSync(
			'git',
			['commit', '-m', 'must not bypass deleted checker'],
			{ cwd, encoding: 'utf8' },
		)
		assert.notEqual(deletedChecker.status, 0)
		assert.match(
			deletedChecker.stderr,
			/Localization checker is missing from the working tree/,
		)
	}))

test('a custom hooks path without a pre-push gate is warned about, never overwritten', () =>
	repository((cwd, git) => {
		git('switch', '-c', 'feat/warn')
		mkdirSync(join(cwd, 'custom-hooks'))
		const own = '#!/bin/sh\necho mine\n'
		writeFileSync(join(cwd, 'custom-hooks', 'pre-push'), own, { mode: 0o755 })
		git('config', 'core.hooksPath', 'custom-hooks')
		const status = (...a) =>
			spawnSync(process.execPath, a, { cwd, encoding: 'utf8' })
		const installed = status(installer)
		assert.match(installed.stderr, /WARNING.*never runs scripts\/pre-push\.mjs/)
		assert.equal(
			readFileSync(join(cwd, 'custom-hooks', 'pre-push'), 'utf8'),
			own,
		)
		const guard = status(resolve('scripts/branch-guard.mjs'))
		assert.match(guard.stderr, /WARNING.*NOT verified/)
		assert.equal(guard.status, 0)
		const preflight = status(resolve('scripts/preflight.mjs'))
		assert.match(preflight.stderr, /WARNING.*NOT verified/)
		rmSync(join(cwd, 'custom-hooks', 'pre-push'))
		assert.match(
			status(resolve('scripts/branch-guard.mjs')).stderr,
			/has no pre-push hook/,
		)
		writeFileSync(
			join(cwd, 'custom-hooks', 'pre-push'),
			'#!/bin/sh\nexec node scripts/pre-push.mjs "$@"\n',
			{ mode: 0o755 },
		)
		assert.doesNotMatch(
			status(resolve('scripts/branch-guard.mjs')).stderr,
			/WARNING/,
		)
		assert.doesNotMatch(
			status(resolve('scripts/preflight.mjs')).stderr,
			/WARNING/,
		)
	}))

test('gate script names match as exact, escaped tokens', async () => {
	const { runsGate } = await import('./hooks-gate.mjs')
	const dir = mkdtempSync(join(tmpdir(), 'reader gate '))
	try {
		writeFileSync(
			join(dir, 'package.json'),
			JSON.stringify({
				scripts: {
					'verify:push': 'node scripts/pre-push.mjs',
					'gate+': 'node scripts/pre-push.mjs',
				},
			}),
		)
		assert.equal(runsGate('pnpm verify:push-dry\n', dir), false)
		assert.equal(runsGate('pnpm verify:push --force\n', dir), true)
		assert.equal(runsGate('pnpm gate+\n', dir), true)
		assert.equal(runsGate('pnpm gate\n', dir), false)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('a non-string script value does not hide the valid gate scripts', async () => {
	const { runsGate } = await import('./hooks-gate.mjs')
	const dir = mkdtempSync(join(tmpdir(), 'reader gate '))
	try {
		writeFileSync(
			join(dir, 'package.json'),
			JSON.stringify({
				scripts: {
					broken: 42,
					nothing: null,
					'verify:push': 'node scripts/pre-push.mjs',
				},
			}),
		)
		assert.equal(runsGate('pnpm verify:push\n', dir), true)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('a commented-out gate does not count; a real package script does', async () => {
	const { runsGate } = await import('./hooks-gate.mjs')
	const dir = mkdtempSync(join(tmpdir(), 'reader gate '))
	try {
		assert.equal(runsGate('# node scripts/pre-push.mjs\nexit 0\n', dir), false)
		assert.equal(runsGate('  node scripts/pre-push.mjs "$@"\n', dir), true)
		assert.equal(runsGate('pnpm verify:push\n', dir), false)
		writeFileSync(
			join(dir, 'package.json'),
			JSON.stringify({
				scripts: {
					'verify:push': 'node scripts/pre-push.mjs',
					'verify:other': 'echo hi',
				},
			}),
		)
		assert.equal(runsGate('pnpm verify:push\n', dir), true)
		assert.equal(runsGate('# pnpm verify:push\n', dir), false)
		assert.equal(runsGate('pnpm verify:other\n', dir), false)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})
