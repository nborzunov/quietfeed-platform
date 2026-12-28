import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifiedBy } from './already-verified.mjs'

const TREE = 'a'.repeat(40)
const run = {
	id: 7,
	event: 'pull_request',
	conclusion: 'success',
	path: '.github/workflows/verify.yml',
	html_url: 'https://github.test/runs/7',
}
const artifact = {
	name: `verified-${TREE}`,
	workflow_run: { id: 7, repository_id: 1, head_repository_id: 1 },
}

/** GitHub's API with one marker, left by one run. */
function github({ artifacts = [artifact], runs = [run] } = {}) {
	return async (path) => {
		const id = /^actions\/runs\/(\d+)$/.exec(path)?.[1]
		if (id) return runs.find((entry) => entry.id === Number(id))
		const name = new URL(path, 'https://x').searchParams.get('name')
		return { artifacts: artifacts.filter((entry) => entry.name === name) }
	}
}

test('code a pull request verified is not verified again', async () => {
	assert.equal(await verifiedBy(TREE, github()), run.html_url)
})

test('other code is verified, for example after main moved', async () => {
	assert.equal(await verifiedBy('b'.repeat(40), github()), null)
})

test('only a finished, successful Verify run of a pull request counts', async () => {
	for (const change of [
		{ conclusion: 'failure' },
		{ conclusion: 'cancelled' },
		// A guardrail job is still running.
		{ conclusion: null },
		{ event: 'push' },
		{ path: '.github/workflows/other.yml' },
	])
		assert.equal(
			await verifiedBy(TREE, github({ runs: [{ ...run, ...change }] })),
			null,
			JSON.stringify(change),
		)
})

test('a fork cannot vouch for code on main', async () => {
	const forked = {
		...artifact,
		workflow_run: { ...artifact.workflow_run, head_repository_id: 2 },
	}
	assert.equal(await verifiedBy(TREE, github({ artifacts: [forked] })), null)
	const unknown = { ...artifact, workflow_run: { id: 7, repository_id: 1 } }
	assert.equal(await verifiedBy(TREE, github({ artifacts: [unknown] })), null)
})

test('a later marker counts when an earlier run failed', async () => {
	const later = {
		...artifact,
		workflow_run: { ...artifact.workflow_run, id: 8 },
	}
	assert.equal(
		await verifiedBy(
			TREE,
			github({
				artifacts: [artifact, later],
				runs: [
					{ ...run, conclusion: 'failure' },
					{ ...run, id: 8, html_url: 'second' },
				],
			}),
		),
		'second',
	)
})
