import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { preflight } from './preflight.mjs'

const args = process.argv.slice(2)
if (args.some((arg) => /^(?:--output|--reporter|--config)(?:=|$)/.test(arg))) {
	console.error(
		'ui:review owns its output, report and fixture configuration. Use --project or --grep to narrow a run.',
	)
	process.exit(1)
}
const errors = preflight('test')
if (errors.length) {
	errors.forEach((e) => console.error(e))
	process.exit(1)
}
fs.mkdirSync('test-results', { recursive: true })
const runDir = fs.mkdtempSync(
	path.resolve(
		'test-results',
		'review-' + new Date().toISOString().replace(/[:.]/g, '-') + '-',
	),
)
const result = spawnSync(
	'pnpm',
	[
		'exec',
		'playwright',
		'test',
		'--grep',
		'review |Retry recovers',
		'--output',
		path.join(runDir, 'screenshots'),
		...args,
	],
	{ stdio: 'inherit', env: { ...process.env, UI_REVIEW_RUN_DIR: runDir } },
)
const captures = []
function visit(dir) {
	if (!fs.existsSync(dir)) return
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name)
		if (entry.isDirectory()) visit(full)
		else if (entry.name.endsWith('.png'))
			captures.push(path.relative(runDir, full))
	}
}
visit(path.join(runDir, 'screenshots'))
fs.writeFileSync(
	path.join(runDir, 'index.json'),
	JSON.stringify(
		{
			createdAt: new Date().toISOString(),
			status: result.status === 0 ? 'passed' : 'failed',
			exitCode: result.status,
			captures: captures.sort(),
			report: 'report/index.html',
		},
		null,
		2,
	) + '\n',
)
console.log('Visual review index: ' + path.join(runDir, 'index.json'))
if (result.error) throw result.error
process.exitCode = result.status ?? 1
