import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mainCheckout, setupEnvironment } from './setup-env.mjs'

function fixture(run) {
	const directory = mkdtempSync(join(tmpdir(), 'reader env '))
	const source = join(directory, 'main checkout')
	const target = join(directory, 'new workspace')
	for (const root of [source, target]) {
		for (const folder of ['packages/api', 'packages/web'])
			mkdirSync(join(root, folder), { recursive: true })
	}
	try {
		run({ source, target })
	} finally {
		rmSync(directory, { recursive: true, force: true })
	}
}

test('copies main checkout env files privately, without printing their values or overwriting local edits', () =>
	fixture(({ source, target }) => {
		for (const file of ['.env', 'packages/api/.env', 'packages/web/.env'])
			writeFileSync(join(source, file), 'LOCAL_TOKEN=fixture-secret\n')
		const output = setupEnvironment(target, source).join('\n')
		assert.doesNotMatch(output, /fixture-secret/)
		for (const file of ['.env', 'packages/api/.env', 'packages/web/.env']) {
			assert.equal(
				readFileSync(join(target, file), 'utf8'),
				'LOCAL_TOKEN=fixture-secret\n',
			)
			if (process.platform !== 'win32')
				assert.equal(statSync(join(target, file)).mode & 0o777, 0o600)
		}
		writeFileSync(join(target, 'packages/api/.env'), 'CUSTOM=preserve\n')
		setupEnvironment(target, source)
		assert.equal(
			readFileSync(join(target, 'packages/api/.env'), 'utf8'),
			'CUSTOM=preserve\n',
		)
	}))

test('falls back to examples and replaces the development session placeholder with a stable random secret', () =>
	fixture(({ source, target }) => {
		writeFileSync(
			join(target, 'packages/api/.env.example'),
			'SESSION_SECRET=local-dev-only-change-me-before-any-deploy\n',
		)
		writeFileSync(
			join(target, 'packages/web/.env.example'),
			'DATABASE_URL=postgres://fixture\n',
		)
		setupEnvironment(target, source)
		const api = readFileSync(join(target, 'packages/api/.env'), 'utf8')
		assert.match(api, /^SESSION_SECRET=[\w-]{43}\n$/)
		assert.equal(
			readFileSync(join(target, 'packages/web/.env'), 'utf8'),
			'DATABASE_URL=postgres://fixture\n',
		)
		setupEnvironment(target, source)
		assert.equal(readFileSync(join(target, 'packages/api/.env'), 'utf8'), api)
	}))

test('preserves existing symlinks, including dangling overrides', () =>
	fixture(({ source, target }) => {
		writeFileSync(join(source, '.env'), 'KEEP=source\n')
		symlinkSync(join(target, 'not-created-yet'), join(target, '.env'))
		assert.match(
			setupEnvironment(target, source).join('\n'),
			/kept existing file/,
		)
	}))

test('discovers the main checkout using Git even with spaces in its path', () =>
	fixture(({ source }) => {
		execFileSync('git', ['init', source], { stdio: 'ignore' })
		assert.equal(mainCheckout(source), realpathSync(source))
	}))

test('finds the main checkout of a submodule from its linked worktree', () =>
	fixture(({ source, target }) => {
		const git = (cwd, ...args) =>
			execFileSync(
				'git',
				[
					'-c',
					'protocol.file.allow=always',
					'-c',
					'user.name=Fixture',
					'-c',
					'user.email=fixture@example.test',
					'-c',
					'core.hooksPath=/dev/null',
					...args,
				],
				{ cwd, stdio: 'ignore' },
			)
		const hub = join(target, 'hub')
		git(target, 'init', hub)
		git(source, 'init')
		git(source, 'commit', '--allow-empty', '-m', 'start')
		git(hub, 'submodule', 'add', source, 'repos/app')
		const linked = join(target, 'linked')
		git(join(hub, 'repos/app'), 'worktree', 'add', linked)
		assert.equal(mainCheckout(linked), realpathSync(join(hub, 'repos/app')))
	}))
