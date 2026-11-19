import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { svelteAutofixer } from '@sveltejs/mcp'
import { changedFiles } from './changed-files.mjs'

const { version } = JSON.parse(
	await readFile('packages/web/node_modules/svelte/package.json', 'utf8'),
)
let failed = false
for (const path of changedFiles().filter((path) =>
	/\.svelte(?:\.ts)?$/.test(path),
)) {
	const code = await readFile(path, 'utf8')
	const result = await svelteAutofixer({
		code,
		desired_svelte_version: version,
		filename: basename(path),
	})
	const diagnostics = [...result.issues, ...result.suggestions].filter(
		(message) => {
			// Only this existing, inspected DOMPurify boundary is exempt; other raw HTML fails.
			if (
				path === 'packages/web/src/lib/components/post-reader.svelte' &&
				code.includes("import { articleHtml } from '#lib/reader/html.ts'") &&
				/let html = \$derived\(articleHtml\(post.content\)\)/.test(code) &&
				[...code.matchAll(/\{@html\s+[^}]+\}/g)]
					.map((match) => match[0])
					.join() === '{@html html}' &&
				message.startsWith('`{@html}` can lead to XSS attack.')
			) {
				console.log(
					`${path}: existing sanitized HTML boundary; review html.ts if changed.`,
				)
				return false
			}
			return true
		},
	)
	if (diagnostics.length) {
		failed = true
		console.error(`${path}\n${diagnostics.join('\n')}`)
	} else console.log(`${path}: checked`)
}
process.exitCode = Number(failed)
