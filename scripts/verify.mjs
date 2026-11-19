import { spawnSync } from 'node:child_process'

if (!process.env.TEST_DATABASE_URL) {
	console.error(
		'Full verification requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database. Use pnpm test for local tests without PostgreSQL.',
	)
	process.exit(1)
}
for (const command of ['check', 'test', 'build', 'test:ui']) {
	const result = spawnSync('pnpm', [command], {
		stdio: 'inherit',
		env: { ...process.env, REQUIRE_DATABASE_TESTS: '1' },
	})
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}
