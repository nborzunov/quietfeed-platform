import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { preflight } from './preflight.mjs'

/**
 * `pnpm verify` runs every stage in order. CI runs stages as parallel jobs
 * (`node scripts/verify.mjs <stage>`), so local and CI verification cannot drift.
 */
export const stages = {
	// Changed-file formatting/Svelte analysis and the design/localization policies.
	static: [
		'check:changed',
		'localization:check',
		'design:check',
		'design:detect',
	],
	// Typechecks and unit, PostgreSQL and tooling tests.
	checks: ['check', 'test'],
	// Production build, then browser contracts against that build.
	ui: ['build', 'test:ui'],
	// The end-to-end cases tagged @smoke: the web app against the real API, PostgreSQL
	// and Redis in Docker. Without Docker it skips, except in CI.
	smoke: ['test:smoke'],
}

const FIXTURE_DATABASE_URL = 'postgres://fixture:fixture@127.0.0.1:1/unused'

export function plan(requested) {
	const names = requested.length ? requested : Object.keys(stages)
	const unknown = names.filter((name) => !(name in stages))
	if (unknown.length)
		throw new Error(
			`Unknown verify stage: ${unknown.join(', ')}. Use ${Object.keys(stages).join(', ')}.`,
		)
	return {
		commands: names.flatMap((name) => stages[name]),
		// The checks and smoke stages need PostgreSQL; the UI stage runs against fixtures.
		mode:
			names.includes('checks') || names.includes('smoke')
				? 'verify'
				: 'verify-ui',
	}
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const { commands, mode } = plan(process.argv.slice(2))
	const errors = preflight(mode)
	if (errors.length) {
		errors.forEach((error) => console.error(error))
		process.exit(1)
	}
	process.env.DATABASE_URL ||=
		process.env.TEST_DATABASE_URL || FIXTURE_DATABASE_URL
	for (const command of commands) {
		const result = spawnSync('pnpm', [command], {
			stdio: 'inherit',
			env: {
				...process.env,
				REQUIRE_DATABASE_TESTS: '1',
				// Browser contracts run against the production build just made.
				UI_SERVER: 'preview',
			},
		})
		if (result.error) throw result.error
		if (result.status !== 0) process.exit(result.status ?? 1)
	}
}
