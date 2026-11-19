import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
if (!args.length && process.env.CHECK_BASE) {
	if (/^0+$/.test(process.env.CHECK_BASE)) args.push('--all')
	else args.push('--base', process.env.CHECK_BASE)
}
if (!args.length && process.env.CI) {
	console.error(
		'CI changed-file checks require CHECK_BASE (PR base SHA / push before SHA) or explicit --base/--all. Fetch full history before comparing.',
	)
	process.exit(1)
}
for (const script of ['format-changed.mjs', 'svelte-changed.mjs']) {
	const result = spawnSync(
		process.execPath,
		[
			'scripts/' + script,
			...(script.startsWith('format') ? ['--check'] : []),
			...args,
		],
		{ stdio: 'inherit' },
	)
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}
