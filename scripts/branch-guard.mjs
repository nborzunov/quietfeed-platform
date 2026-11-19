import { execFileSync } from 'node:child_process'

function assertFeatureBranch(cwd = process.cwd()) {
	const branch = execFileSync(
		'git',
		['symbolic-ref', '--quiet', '--short', 'HEAD'],
		{ cwd, encoding: 'utf8' },
	).trim()
	if (['main', 'master'].includes(branch)) {
		throw new Error(
			`Commits on ${branch} are blocked. Create a feature branch first: git switch -c <branch>`,
		)
	}
	return branch
}

try {
	assertFeatureBranch()
} catch (error) {
	console.error(error.message)
	process.exitCode = 1
}
