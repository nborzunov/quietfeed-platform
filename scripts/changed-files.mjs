import { execFileSync } from 'node:child_process'

export function changedFiles(args = process.argv.slice(2)) {
	const staged = args.includes('--staged')
	const index = args.indexOf('--base')
	if (staged && index !== -1)
		throw new Error('Choose --staged or --base, not both.')
	if (index !== -1 && !args[index + 1])
		throw new Error('--base requires a Git ref.')
	const git = (args) =>
		execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean)
	let ref = 'HEAD'
	if (index !== -1)
		ref = execFileSync('git', ['merge-base', args[index + 1], 'HEAD'], {
			encoding: 'utf8',
		}).trim()
	if (args.includes('--all')) {
		if (staged || index !== -1)
			throw new Error('Choose --all, --staged or --base, not a combination.')
		return git(['ls-files', '-z'])
	}
	const paths = git([
		'diff',
		'--name-only',
		'-z',
		'--diff-filter=ACMR',
		...(staged ? ['--cached'] : [ref]),
	])
	if (!staged && index === -1)
		paths.push(...git(['ls-files', '--others', '--exclude-standard', '-z']))
	return [...new Set(paths)]
}
