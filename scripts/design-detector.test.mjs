import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'

test('blockquote waiver covers its declaration without hiding another side accent', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-detector-'))
	const file = path.join(dir, 'quotes.css')
	const quote =
		'.prose :where(blockquote) {\n/* impeccable-disable-next-line side-tab: retained article quotation treatment */\nborder-left:3px solid var(--color-accent);\nborder-radius:0 1rem 1rem 0;\n}'
	const run = () =>
		spawnSync(
			process.execPath,
			['node_modules/impeccable/cli/bin/cli.js', 'detect', '--json', file],
			{ encoding: 'utf8' },
		)
	try {
		fs.writeFileSync(file, quote)
		let result = run()
		assert.equal(result.status, 0, result.stderr)
		fs.writeFileSync(
			file,
			quote + '\n.bad-card {border-left:4px solid red;border-radius:12px;}',
		)
		result = run()
		assert.equal(result.status, 2, result.stderr)
		assert.ok(
			JSON.parse(result.stdout).some((f) => f.antipattern === 'side-tab'),
		)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})
