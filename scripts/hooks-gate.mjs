import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * Is the pre-push gate (scripts/pre-push.mjs) reachable from the hooks
 * directory Git actually uses? A custom `core.hooksPath` is never overwritten by
 * the installer, so without a chained pre-push, pushes pass unverified.
 *
 *   ok        pre-push exists and runs scripts/pre-push.mjs
 *   missing   no executable pre-push hook at all
 *   unchained a pre-push hook exists but never runs scripts/pre-push.mjs
 *   unknown   not a Git checkout
 */
export function prePushGateStatus(cwd = process.cwd()) {
	let dir
	try {
		dir = resolve(
			cwd,
			execFileSync('git', ['rev-parse', '--git-path', 'hooks'], {
				cwd,
				encoding: 'utf8',
				stdio: ['ignore', 'pipe', 'ignore'],
			}).trim(),
		)
	} catch {
		return { state: 'unknown', dir: null }
	}
	const hook = join(dir, 'pre-push')
	if (!existsSync(hook) || !(statSync(hook).mode & 0o111))
		return { state: 'missing', dir }
	return {
		state: readFileSync(hook, 'utf8').includes('pre-push.mjs')
			? 'ok'
			: 'unchained',
		dir,
	}
}

/** A loud, actionable warning, or null when the gate is in place. */
export function prePushGateWarning(cwd = process.cwd()) {
	const { state, dir } = prePushGateStatus(cwd)
	if (state === 'ok' || state === 'unknown') return null
	const problem =
		state === 'missing'
			? `has no pre-push hook`
			: `has a pre-push hook that never runs scripts/pre-push.mjs`
	return `WARNING: the active Git hooks directory (${dir}) ${problem}, so \`git push\` is NOT verified. Add \`exec node scripts/pre-push.mjs "$@"\` to ${join(dir, 'pre-push')} (it reads the push lines on stdin), or run \`pnpm hooks:install\` with no custom core.hooksPath. Existing hooks are never overwritten.`
}
