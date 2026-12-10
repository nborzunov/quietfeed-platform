import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const [fallbackPath, templatePath] = process.argv.slice(2)
const fallback = readFileSync(fallbackPath, 'utf8').replace(/\r\n?/g, '\n')
const template = readFileSync(templatePath, 'utf8')
// Only the two build-owned inline scripts are expected: the early theme
// initializer and SvelteKit's generated bootstrap. Hash the bytes browsers see.
const scripts = [...fallback.matchAll(/<script>([\s\S]*?)<\/script>/g)]
if (scripts.length !== 2 || !template.includes('__SPA_SCRIPT_HASHES__'))
	throw new Error('Review the SPA inline scripts and the Caddy CSP template')
const hashes = scripts.map(([, body]) => {
	const hash = createHash('sha256').update(body).digest('base64')
	return `'sha256-${hash}'`
})
process.stdout.write(
	template.replace('__SPA_SCRIPT_HASHES__', hashes.join(' ')),
)
