import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { preflight } from './preflight.mjs'
import { plan, stages } from './verify.mjs'

test('full verification runs every stage in order and requires PostgreSQL', () => {
	assert.deepEqual(plan([]), {
		commands: [
			...stages.static,
			...stages.checks,
			...stages.ui,
			...stages.smoke,
		],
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
		'test:smoke',
	])
})

test('CI stages split the same commands without overlap', () => {
	const split = ['static', 'checks', 'ui', 'smoke'].flatMap(
		(name) => plan([name]).commands,
	)
	assert.deepEqual(split, plan([]).commands)
	assert.equal(plan(['checks']).mode, 'verify')
	assert.equal(plan(['ui']).mode, 'verify-ui')
	assert.equal(plan(['smoke']).mode, 'verify')
})

test('CI runs each stage after static in a job the required check waits for', () => {
	const root = new URL('../', import.meta.url)
	const workflow = readFileSync(
		new URL('.github/workflows/verify.yml', root),
		'utf8',
	)
	const { scripts } = JSON.parse(
		readFileSync(new URL('package.json', root), 'utf8'),
	)
	const names = Object.keys(stages).filter((name) => name !== 'static')
	const needs = /\n {2}verify:\n[\s\S]*?needs: \[([^\]]*)\]/.exec(workflow)
	// `e2e` is no stage of `pnpm verify`: CI runs it as its own job.
	assert.deepEqual(needs?.[1].split(', '), [...names, 'e2e', 'merged'])
	assert.match(
		workflow,
		/\n {2}e2e:\n(?:(?: {4}.*)?\n)*? +- run: pnpm test:e2e --grep-invert @smoke\n/,
	)
	assert.ok(workflow.includes("needs.e2e.result != 'success'"))
	for (const name of names) {
		assert.equal(scripts[`verify:${name}`], `node scripts/verify.mjs ${name}`)
		assert.match(
			workflow,
			new RegExp(
				`\\n  ${name}:\\n(?:(?: {4}.*)?\\n)*? +- run: .*verify:${name}`,
			),
		)
		assert.ok(workflow.includes(`needs.${name}.result != 'success'`))
	}
})

test('every CI job runs unless a pull request already verified the same code', () => {
	const workflow = readFileSync(
		new URL('../.github/workflows/verify.yml', import.meta.url),
		'utf8',
	)
	const jobs = [
		...workflow
			.slice(workflow.indexOf('\njobs:\n'))
			.matchAll(/^ {2}(\w+):\n((?:(?: {4}.*)?\n)+)/gm),
	]
	assert.ok(jobs.length >= 8)
	for (const [, name, body] of jobs) {
		if (name === 'merged' || name === 'verify') continue
		assert.match(body, /^ {4}needs: merged$/m, name)
		assert.ok(
			body.includes(
				"if: ${{ !cancelled() && needs.merged.outputs.verified != 'true' }}",
			),
			name,
		)
	}
	const verify = jobs.find(([, name]) => name === 'verify')[2]
	assert.ok(
		verify.includes("if: needs.merged.outputs.verified != 'true' && (needs."),
	)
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
