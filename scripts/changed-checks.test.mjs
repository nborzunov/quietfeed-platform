import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import * as prettier from 'prettier'

const root = process.cwd()
test('clean PR checkout still checks committed formatting and Svelte diagnostics against its base', async () => {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-changed-checks-'))
	const git = (...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		}).trim()
	const run = (base) =>
		spawnSync(
			process.execPath,
			[path.join(root, 'scripts/changed-checks.mjs'), '--base', base],
			{ cwd, encoding: 'utf8', env: { ...process.env, CI: '1' } },
		)
	try {
		fs.symlinkSync(path.join(root, 'scripts'), path.join(cwd, 'scripts'), 'dir')
		fs.symlinkSync(
			path.join(root, 'node_modules'),
			path.join(cwd, 'node_modules'),
			'dir',
		)
		fs.mkdirSync(path.join(cwd, 'packages/web'), { recursive: true })
		fs.symlinkSync(
			path.join(root, 'packages/web/node_modules'),
			path.join(cwd, 'packages/web/node_modules'),
			'dir',
		)
		git('init', '-b', 'feature')
		git('config', 'user.name', 'Changed checks fixture')
		git('config', 'user.email', 'fixture@local.test')
		git('add', 'scripts', 'node_modules', 'packages')
		git('commit', '-m', 'baseline')
		const base = git('rev-parse', 'HEAD')
		fs.writeFileSync(path.join(cwd, 'bad.json'), '{"value":1}')
		git('add', 'bad.json')
		git('commit', '-m', 'committed formatting defect')
		assert.equal(git('status', '--porcelain'), '')
		let result = run(base)
		assert.notEqual(result.status, 0)
		assert.match(result.stdout + result.stderr, /Formatting: bad.json/)
		fs.writeFileSync(
			path.join(cwd, 'bad.json'),
			await prettier.format('{"value":1}', { parser: 'json' }),
		)
		fs.writeFileSync(
			path.join(cwd, 'bad.svelte'),
			await prettier.format(
				'<script>const html = "<p>unsafe</p>"</script><div>{@html html}</div>',
				{ parser: 'svelte', plugins: ['prettier-plugin-svelte'] },
			),
		)
		git('add', '.')
		git('commit', '-m', 'committed Svelte defect')
		result = run(base)
		assert.notEqual(result.status, 0)
		assert.match(result.stdout + result.stderr, /XSS/)
		fs.writeFileSync(
			path.join(cwd, 'bad.svelte'),
			await prettier.format('<p>Safe text</p>', {
				parser: 'svelte',
				plugins: ['prettier-plugin-svelte'],
			}),
		)
		git('add', '.')
		git('commit', '-m', 'valid change')
		result = run(base)
		assert.equal(result.status, 0, result.stdout + result.stderr)
	} finally {
		fs.rmSync(cwd, { recursive: true, force: true })
	}
})

test('CI cannot silently inspect an empty working tree without a comparison revision', () => {
	const result = spawnSync(process.execPath, ['scripts/changed-checks.mjs'], {
		encoding: 'utf8',
		env: { ...process.env, CI: '1', CHECK_BASE: '' },
	})
	assert.notEqual(result.status, 0)
	assert.match(result.stderr, /require CHECK_BASE/)
})
