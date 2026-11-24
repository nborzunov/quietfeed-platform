import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { prePushGateWarning } from './hooks-gate.mjs'

export function preflight(
	mode,
	{ nodeVersion = process.versions.node, env = process.env } = {},
) {
	const errors = []
	if (Number(nodeVersion.split('.')[0]) < 24)
		errors.push(
			`Node 24 or later is required; found ${nodeVersion}. Select an installed Node 24 runtime and rerun the command. No runtime is installed automatically.`,
		)
	if (mode === 'verify' && !env.TEST_DATABASE_URL)
		errors.push(
			'Full verification requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database; migrations run against it. Use pnpm test for tests without PostgreSQL.',
		)
	if (mode === 'build' && !env.DATABASE_URL)
		errors.push(
			'Build requires DATABASE_URL. For a build that will not access a database, use DATABASE_URL=postgres://fixture:fixture@127.0.0.1:1/unused pnpm build.',
		)
	return errors
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const errors = preflight(process.argv[2] ?? 'verify')
	errors.forEach((error) => console.error(error))
	if ((process.argv[2] ?? 'verify') === 'verify') {
		const warning = prePushGateWarning()
		if (warning) console.error(warning)
	}
	process.exitCode = Number(errors.length > 0)
}
