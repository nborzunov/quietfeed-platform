import { execFileSync, spawnSync } from 'node:child_process'
import {
	copyFileSync,
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	realpathSync,
	statSync,
	writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prePushGateWarning } from './hooks-gate.mjs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
if (
	spawnSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' }).status === 0
) {
	const common = resolve(git('rev-parse', '--git-common-dir'))
	const target = join(common, 'reader-hooks')
	const configured = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
		encoding: 'utf8',
	}).stdout.trim()
	const activePath = resolve(git('rev-parse', '--git-path', 'hooks'))
	const active = existsSync(activePath) ? realpathSync(activePath) : activePath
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
	const managedTarget = existsSync(join(target, '.reader-guard'))
	const owned = active === target && managedTarget
	const missingConfiguredPath = configured && !existsSync(active)
	if (
		!owned &&
		!missingConfiguredPath &&
		((configured && !ownLegacyHook) ||
			hooks.some((name) => !ownLegacyHook || name !== 'pre-commit'))
	) {
		console.warn(
			`Existing hooks preserved: ${active}. Chain scripts/branch-guard.mjs and node scripts/localization-check.mjs --staged from pre-commit, and scripts/setup-env.mjs from post-checkout, and node scripts/pre-push.mjs "$@" from pre-push (it reads the push lines on stdin).`,
		)
		const warning = prePushGateWarning()
		if (warning) console.warn(warning)
	} else {
		mkdirSync(target, { recursive: true })
		copyFileSync(
			join(dirname(fileURLToPath(import.meta.url)), 'branch-guard.mjs'),
			join(target, 'branch-guard.mjs'),
		)
		const guard = join(target, 'branch-guard.mjs').replaceAll("'", "'\\''")
		writeFileSync(
			join(target, 'pre-commit'),
			`#!/bin/sh\nnode '${guard}' || exit $?\n# Older branches may predate localization enforcement.\nif [ -f scripts/localization-check.mjs ]; then\n  exec node scripts/localization-check.mjs --staged\nfi\nif git cat-file -e :scripts/localization-check.mjs 2>/dev/null || git cat-file -e HEAD:scripts/localization-check.mjs 2>/dev/null; then\n  echo 'Localization checker is missing from the working tree; restore scripts/localization-check.mjs before committing.' >&2\n  exit 1\nfi\n`,
			{ mode: 0o755 },
		)
		writeFileSync(
			join(target, 'pre-push'),
			`#!/bin/sh\n# Older branches may predate the pre-push gate.\nif [ -f scripts/pre-push.mjs ]; then\n  exec node scripts/pre-push.mjs "$@"\nfi\nexit 0\n`,
			{ mode: 0o755 },
		)
		writeFileSync(
			join(target, '.reader-guard'),
			'Reader feature-branch guard\n',
		)
		chmodSync(join(target, 'pre-commit'), 0o755)
		chmodSync(join(target, 'pre-push'), 0o755)
		copyFileSync(
			join(dirname(fileURLToPath(import.meta.url)), 'setup-env.mjs'),
			join(target, 'setup-env.mjs'),
		)
		const setup = join(target, 'setup-env.mjs').replaceAll("'", "'\\''")
		const checkoutHook = join(target, 'post-checkout')
		const checkoutScript = `#!/bin/sh\nexec node '${setup}'\n`
		const previousCheckout = existsSync(checkoutHook)
			? readFileSync(checkoutHook, 'utf8')
			: ''
		const generatedCheckout = previousCheckout
			.match(/^#!\/bin\/sh\nexec node '(.+\/setup-env\.mjs)'\n$/)?.[1]
			?.replaceAll("'\\''", "'")
		const staleGeneratedCheckout =
			managedTarget &&
			generatedCheckout &&
			basename(dirname(generatedCheckout)) === 'reader-hooks' &&
			!existsSync(generatedCheckout)
		if (!existsSync(checkoutHook) || staleGeneratedCheckout) {
			writeFileSync(checkoutHook, checkoutScript, {
				mode: 0o755,
			})
		} else if (readFileSync(checkoutHook, 'utf8') !== checkoutScript) {
			console.warn(
				`Existing post-checkout preserved. Chain node '${setup}' from ${checkoutHook} to enable environment setup.`,
			)
		}
		execFileSync('git', ['config', '--local', 'core.hooksPath', target])
		console.log(
			'Installed shared branch/localization guards, the pre-push gate and workspace environment setup.',
		)
	}
}
