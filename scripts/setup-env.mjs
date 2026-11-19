import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function mainCheckout(root) {
	try {
		const common = execFileSync(
			'git',
			['rev-parse', '--path-format=absolute', '--git-common-dir'],
			{ cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
		).trim()
		return basename(common) === '.git' ? dirname(common) : root
	} catch {
		return root
	}
}

/** Copy local configuration without logging values or replacing workspace overrides. */
export function setupEnvironment(root, sourceRoot = mainCheckout(root)) {
	const results = []
	for (const file of ['.env', 'packages/api/.env', 'packages/web/.env']) {
		const target = join(root, file)
		if (!existsSync(dirname(target))) continue
		try {
			lstatSync(target)
			results.push(`${file}: kept existing file`)
			continue
		} catch (error) {
			if (error.code !== 'ENOENT') throw error
		}
		const original = join(sourceRoot, file)
		const example = `${target}.example`
		const source = existsSync(original) ? original : example
		if (!existsSync(source)) continue
		let content = readFileSync(source)
		if (source === example && file === 'packages/api/.env') {
			content = Buffer.from(
				content
					.toString()
					.replace(
						'SESSION_SECRET=local-dev-only-change-me-before-any-deploy',
						`SESSION_SECRET=${randomBytes(32).toString('base64url')}`,
					),
			)
		}
		try {
			writeFileSync(target, content, { flag: 'wx', mode: 0o600 })
			results.push(
				`${file}: created from ${source === example ? '.env.example' : 'main checkout'}`,
			)
		} catch (error) {
			// Exclusive creation also preserves symlinks and concurrent setup writes.
			if (error.code !== 'EEXIST') throw error
			results.push(`${file}: kept existing file`)
		}
	}
	return results
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
	try {
		for (const result of setupEnvironment(process.cwd())) console.log(result)
	} catch (error) {
		console.error(`Environment setup failed: ${error.message}`)
		process.exitCode = 1
	}
}
