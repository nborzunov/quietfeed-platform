import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Did a pull request already verify exactly this code? A Verify run on a pull
 * request leaves an artifact named after the Git tree it tested (the contents
 * of every file). A merge whose tree is the same needs no second run; any
 * other push to main, or a doubt, gets the full one.
 *
 * Writes `verified=true` or `verified=false` to GITHUB_OUTPUT.
 */

const WORKFLOW = '.github/workflows/verify.yml'

/**
 * The run that verified `tree`, or null. `get` reads a path of this
 * repository from GitHub's API.
 */
export async function verifiedBy(tree, get) {
	const { artifacts } = await get(
		`actions/artifacts?per_page=100&name=verified-${tree}`,
	)
	for (const { workflow_run: source } of artifacts) {
		// Anyone can open a pull request from a fork and change what it runs.
		if (!source || source.head_repository_id !== source.repository_id) continue
		const run = await get(`actions/runs/${source.id}`)
		if (
			run?.conclusion === 'success' &&
			run.event === 'pull_request' &&
			run.path?.split('@')[0] === WORKFLOW
		)
			return run.html_url
	}
	return null
}

async function main(env) {
	const get = async (path) => {
		const response = await fetch(
			`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`,
			{
				headers: {
					accept: 'application/vnd.github+json',
					authorization: `Bearer ${env.GITHUB_TOKEN}`,
				},
				signal: AbortSignal.timeout(20_000),
			},
		)
		if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
		return response.json()
	}
	let run = null
	try {
		const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
			encoding: 'utf8',
		}).trim()
		run = await verifiedBy(tree, get)
		console.log(
			run
				? `Already verified by ${run}: the tests are not repeated.`
				: `No pull request verified tree ${tree}: running everything.`,
		)
	} catch (error) {
		console.log(`Could not tell (${error.message}): running everything.`)
	}
	appendFileSync(env.GITHUB_OUTPUT, `verified=${run !== null}\n`)
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
	await main(process.env)
