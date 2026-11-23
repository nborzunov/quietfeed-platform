import { spawnSync } from 'node:child_process'

import { preflight } from './preflight.mjs'

const errors = preflight('verify')
if (errors.length) {
	errors.forEach((error) => console.error(error))
	process.exit(1)
}
process.env.DATABASE_URL ||= process.env.TEST_DATABASE_URL
for (const command of [
	'check:changed',
	'localization:check',
	'design:check',
	'design:detect',
	'check',
	'test',
	'build',
	'test:ui',
]) {
	const result = spawnSync('pnpm', [command], {
		stdio: 'inherit',
		env: { ...process.env, REQUIRE_DATABASE_TESTS: '1' },
	})
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}
