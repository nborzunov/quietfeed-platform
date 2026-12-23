/*
 * Measures the localization checker on the real app: replaces every use of a
 * message catalog with an inline word and lists the replacements the checker
 * does not report. All uses change at once, each to its own word, so one
 * scan covers every place the app shows text.
 */
import fs from 'node:fs'
import { catalogs, checkSources, readSources } from './localization-check.mjs'
import { isTest } from './localization-repeats.mjs'

/** Ends of `m.a.b`, extended over the call's arguments when it is called. */
function useEnd(source, end) {
	if (source[end] !== '(') return end
	let depth = 0
	let quote
	for (let at = end; at < source.length; at++) {
		const char = source[at]
		if (quote) {
			if (char === '\\') at++
			else if (char === quote) quote = undefined
		} else if (/['"`]/.test(char)) quote = char
		else if (char === '(') depth++
		else if (char === ')' && --depth === 0) return at + 1
	}
	throw new Error('Unbalanced call')
}

const valueAt = (catalog, keys) =>
	keys.reduce((value, key) => value?.[key], catalog)
const isGroup = (value) => typeof value === 'object' && value !== null

/** Every message one file uses, in source order; groups of messages are not one. */
export function catalogUses(source, catalog) {
	const imported = source.match(
		/import\s*\{[^}]*\bmessages(?:\s+as\s+(\w+))?[^}]*\}\s*from\s*['"][^'"]*i18n\/en(?:\.\w+)?['"]/,
	)
	if (!imported) return []
	const names = new Map([[imported[1] ?? 'messages', catalog]])
	// `const t = m.topics` names a group; its members are uses too.
	for (const [, name, root, keys] of source.matchAll(
		/const (\w+) = (\w+)((?:\.\w+)+)\s*;?\n/g,
	)) {
		const group = names.has(root)
			? valueAt(names.get(root), keys.split('.').slice(1))
			: undefined
		if (isGroup(group)) names.set(name, group)
	}
	const uses = []
	for (const [name, root] of names)
		for (const match of source.matchAll(
			new RegExp(`(?<![\\w.$'"/@])${name}((?:\\??\\.\\w+)+)`, 'g'),
		)) {
			const keys = match[1].split(/\??\./).slice(1)
			// Drop `.length`, `.map` and other steps past the message itself.
			let depth = 1
			while (
				depth < keys.length &&
				isGroup(valueAt(root, keys.slice(0, depth)))
			)
				depth++
			const value = valueAt(root, keys.slice(0, depth))
			if (isGroup(value) || value === undefined) continue
			const dropped = keys
				.slice(depth)
				.reduce((sum, key) => sum + key.length + 1, 0)
			const nameEnd = match.index + match[0].length - dropped
			const end = dropped ? nameEnd : useEnd(source, nameEnd)
			uses.push({ start: match.index, nameEnd, end })
		}
	return uses.sort((a, b) => a.start - b.start)
}

/** Replaces every use and returns those the checker did not report. */
export function missedMutations(sources, catalogs) {
	// Tests don't show text; `localization-repeats.test.mjs` covers their rule.
	const app = [...sources].filter(([file]) => !isTest(file))
	const mutated = new Map(app)
	const all = []
	for (const [file, source] of app) {
		const catalog = catalogs[file.startsWith('packages/api/') ? 'api' : 'web']
		const uses = catalogUses(source, catalog)
		if (!uses.length) continue
		const edits = []
		for (const use of uses) {
			use.word = `zq${all.length}copy`
			use.file = file
			all.push(use)
			// The arguments stay, so a message inside them is still tested.
			if (use.end === use.nameEnd)
				edits.push([use.start, use.nameEnd, `'${use.word}'`])
			else {
				edits.push([use.start, use.nameEnd + 1, `['${use.word}', `])
				edits.push([use.end - 1, use.end, `].join('')`])
			}
		}
		let text = source
		for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0]))
			text = text.slice(0, start) + value + text.slice(end)
		mutated.set(file, text)
	}
	const findings = checkSources(mutated)
	const broken = findings.find((item) =>
		['parse-error', 'analysis-error'].includes(item.rule),
	)
	if (broken)
		throw new Error('A mutation broke the source: ' + JSON.stringify(broken))
	const reported = new Set(
		findings.flatMap((item) => item.value.match(/zq\d+copy/g) ?? []),
	)
	const missed = all
		.filter((use) => !reported.has(use.word))
		.map((use) => {
			const source = sources.get(use.file)
			const line = source.slice(0, use.start).split('\n').length
			const text = source.slice(use.start, use.end).replace(/\s+/g, ' ')
			return `${use.file}:${line} ${text}`
		})
	return { total: all.length, missed }
}

/** The catalogs' own values, to tell a message from a group of them. */
export async function readCatalogs() {
	const load = async (file) => {
		const url = new URL('../' + file, import.meta.url)
		return fs.existsSync(url) ? (await import(url)).messages : {}
	}
	return { web: await load(catalogs[0]), api: await load(catalogs[1]) }
}

if (import.meta.main) {
	const { total, missed } = missedMutations(readSources(), await readCatalogs())
	for (const item of missed) console.log(item)
	console.log(`Missed ${missed.length} of ${total} mutations`)
	if (missed.length) process.exitCode = 1
}
