import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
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
