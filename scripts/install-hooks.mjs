import { execFileSync, spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

if (
	spawnSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' }).status === 0
) {
	const configured = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
		encoding: 'utf8',
	}).stdout.trim()
	if (configured && resolve(configured) !== resolve('.githooks')) {
		console.warn(
			`Existing hooksPath preserved: ${configured}. Chain scripts/branch-guard.mjs from your pre-commit hook.`,
		)
	} else {
		execFileSync('git', ['config', '--local', 'core.hooksPath', '.githooks'])
		console.log('Installed feature-branch commit guard.')
	}
}
