import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('real pre-commit hook blocks protected branches and permits feature commits', () => {
	const cwd = mkdtempSync(join(tmpdir(), 'reader-branch-guard-'))
	const git = (...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		})
	try {
		git('init', '-b', 'main')
		git('config', 'user.name', 'Branch guard test')
		git('config', 'user.email', 'guard@local.test')
		git('config', 'commit.gpgsign', 'false')
		git('config', 'core.hooksPath', '.git/hooks')
		mkdirSync(join(cwd, '.git/hooks'), { recursive: true })
		writeFileSync(
			join(cwd, '.git/hooks/pre-commit'),
			`#!/bin/sh\nexec node '${resolve('scripts/branch-guard.mjs').replaceAll("'", "'\\''")}'\n`,
			{ mode: 0o755 },
		)
		for (const branch of ['main', 'master']) {
			git('symbolic-ref', 'HEAD', `refs/heads/${branch}`)
			const result = spawnSync(
				'git',
				['commit', '--allow-empty', '-m', 'blocked'],
				{ cwd, encoding: 'utf8' },
			)
			assert.notEqual(result.status, 0)
			assert.match(result.stderr, /Create a feature branch first/)
		}
		git('switch', '-c', 'feat/guard-test')
		git('commit', '--allow-empty', '-m', 'allowed')
		assert.equal(git('log', '-1', '--format=%s').trim(), 'allowed')
	} finally {
		rmSync(cwd, { recursive: true, force: true })
	}
})
