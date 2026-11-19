import { readFile, writeFile } from 'node:fs/promises'
import * as prettier from 'prettier'
import { changedFiles } from './changed-files.mjs'

let failed = false
for (const path of changedFiles()) {
	const info = await prettier.getFileInfo(path, {
		ignorePath: '.prettierignore',
		plugins: ['prettier-plugin-svelte'],
	})
	if (info.ignored || !info.inferredParser) continue
	const before = await readFile(path, 'utf8')
	const options = (await prettier.resolveConfig(path)) ?? {}
	const after = await prettier.format(before, {
		...options,
		parser: info.inferredParser,
		plugins: [
			...new Set([...(options.plugins ?? []), 'prettier-plugin-svelte']),
		],
		filepath: path,
	})
	if (before === after) continue
	if (process.argv.includes('--check')) {
		console.error(`Formatting: ${path}`)
		failed = true
	} else {
		await writeFile(path, after)
		console.log(`Formatted ${path}`)
	}
}
process.exitCode = Number(failed)
