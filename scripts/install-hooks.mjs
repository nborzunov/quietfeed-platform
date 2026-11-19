import { execFileSync, spawnSync } from 'node:child_process'
import {
	copyFileSync,
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	statSync,
	writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
if (
	spawnSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' }).status === 0
) {
	const common = resolve(git('rev-parse', '--git-common-dir'))
	const target = join(common, 'reader-hooks')
	const configured = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
		encoding: 'utf8',
	}).stdout.trim()
	const active = resolve(git('rev-parse', '--git-path', 'hooks'))
	const ownLegacyHook =
		resolve('.githooks') === active &&
		existsSync(join(active, 'pre-commit')) &&
		readFileSync(join(active, 'pre-commit'), 'utf8') ===
			'#!/bin/sh\nexec node scripts/branch-guard.mjs\n'
	let hooks = []
	if (existsSync(active)) {
		hooks = readdirSync(active).filter(
			(name) =>
				!name.endsWith('.sample') &&
				statSync(join(active, name)).isFile() &&
				statSync(join(active, name)).mode & 0o111,
		)
	}
	const owned = active === target && existsSync(join(target, '.reader-guard'))
	if (
		!owned &&
		((configured && !ownLegacyHook) ||
			hooks.some((name) => !ownLegacyHook || name !== 'pre-commit'))
	) {
		console.warn(
			`Existing hooks preserved: ${active}. Chain scripts/branch-guard.mjs from your pre-commit hook.`,
		)
	} else {
		mkdirSync(target, { recursive: true })
		copyFileSync(
			join(dirname(fileURLToPath(import.meta.url)), 'branch-guard.mjs'),
			join(target, 'branch-guard.mjs'),
		)
		const guard = join(target, 'branch-guard.mjs').replaceAll("'", "'\\''")
		writeFileSync(
			join(target, 'pre-commit'),
			`#!/bin/sh\nexec node '${guard}'\n`,
			{ mode: 0o755 },
		)
		writeFileSync(
			join(target, '.reader-guard'),
			'Reader feature-branch guard\n',
		)
		chmodSync(join(target, 'pre-commit'), 0o755)
		execFileSync('git', ['config', '--local', 'core.hooksPath', target])
		console.log('Installed checkout-independent feature-branch commit guard.')
	}
}
