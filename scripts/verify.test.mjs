import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { preflight } from './preflight.mjs'
import { plan, stages } from './verify.mjs'

test('full verification runs every stage in order and requires PostgreSQL', () => {
	assert.deepEqual(plan([]), {
		commands: [...stages.static, ...stages.checks, ...stages.ui],
		mode: 'verify',
	})
	assert.deepEqual(plan([]).commands, [
		'check:changed',
		'localization:check',
		'design:check',
		'design:detect',
		'check',
		'test',
		'build',
		'test:ui',
	])
})

test('CI stages split the same commands without overlap', () => {
	const split = ['static', 'checks', 'ui'].flatMap(
		(name) => plan([name]).commands,
	)
	assert.deepEqual(split, plan([]).commands)
	assert.equal(plan(['checks']).mode, 'verify')
	assert.equal(plan(['ui']).mode, 'verify-ui')
})

test('the UI stage needs no database, and the browser runs against the build', () => {
	assert.deepEqual(
		preflight('verify-ui', { nodeVersion: '24.9.0', env: {} }),
		[],
	)
	assert.deepEqual(stages.ui, ['build', 'test:ui'])
})

test('an unknown stage fails instead of silently verifying less', () => {
	assert.throws(() => plan(['browser']), /Unknown verify stage: browser/)
})

test('the CI browser image matches the installed Playwright version', () => {
	const root = new URL('../', import.meta.url)
	const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
	const workflow = readFileSync(
		new URL('.github/workflows/verify.yml', root),
		'utf8',
	)
	const image = /mcr\.microsoft\.com\/playwright:v([\d.]+)-/.exec(workflow)
	assert.ok(
		image,
		'verify.yml should run browser contracts in the Playwright image',
	)
	assert.equal(image[1], pkg.devDependencies['@playwright/test'])
})
