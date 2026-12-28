/*
 * Fails when authored interface or email text sits outside the message catalogs.
 *
 * Four rules. Three for the app, from exact to broad:
 * - `inline-text`: a literal that can reach a place where text is shown, found
 *   by tracing the whole program (`localization-trace.mjs`).
 * - `unlisted-text`: a literal that reads like a sentence or a label but whose
 *   use the tracer can't explain. Unknown means reported, not skipped.
 * - `raw-error`: an API response that carries an exception's English message
 *   instead of a code.
 *
 * And one for its tests (`localization-repeats.mjs`):
 * - `repeated-text`: a test that writes out a catalog message instead of reading
 *   it from the catalog, so a rewording would break it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
	copyAttribute,
	copyName,
	eachObject,
	htmlText,
	keyName,
	Program,
	showStyledAttributes,
	readModule,
	textual,
	ts,
} from './localization-trace.mjs'
import { isTest, repeats } from './localization-repeats.mjs'

const K = ts.SyntaxKind
const policyPath = 'localization-policy.json'
const extensions = /\.(?:svelte|html|css|[cm]?[jt]s)$/
export const catalogs = [
	'packages/web/src/lib/i18n/en.ts',
	'packages/api/src/infrastructure/i18n/en.ts',
]
const trusted = (file) => catalogs.includes(file)
const isApi = (file) => file.startsWith('packages/api/src/')
/** The fields whose text a reader gets, by the folder that writes them. */
const deliveredFields = {
	'packages/api/src/infrastructure/mail/': [
		'subject',
		'preheader',
		'text',
		'html',
	],
	'packages/api/src/infrastructure/push/': ['title', 'body'],
}
const deliveredBy = (file) =>
	Object.entries(deliveredFields).find(([folder]) =>
		file.startsWith(folder),
	)?.[1] ?? []
const relevant = (file) =>
	extensions.test(file) &&
	!/\.(?:test|spec)\.[cm]?[jt]s$/.test(file) &&
	!file.endsWith('.d.ts') &&
	!trusted(file) &&
	((file.startsWith('packages/web/src/') &&
		!file.startsWith('packages/web/src/lib/server/') &&
		file !== 'packages/web/src/env.ts') ||
		(isApi(file) && !/^packages\/api\/src\/(?:test|bench)\//.test(file)))

/** Properties of the Web platform that show what they are given. */
const shownBy = {
	alert: [0],
	confirm: [0],
	prompt: [0, 1],
	createTextNode: [0],
	insertAdjacentText: [1],
	insertAdjacentHTML: [1],
	setCustomValidity: [0],
	fillText: [0],
	strokeText: [0],
}

/** Traces every place a file shows text. */
function traceSinks(module, program) {
	for (const { value, offset } of module.texts ?? [])
		program.found(module, offset, value)
	for (const { node, path: at, copyFields } of module.shown ?? []) {
		if (copyFields) spreadCopy(node, program)
		else program.trace(node, at)
	}
	if (module.styles)
		eachObject(module.styles, (node) => {
			if (
				node.type !== 'Declaration' ||
				!['content', '--tw-content'].includes(node.property)
			)
				return
			const value = node.value.replace(
				/\b(?:url|attr|var|counters?)\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)]*)\s*\)/gi,
				'',
			)
			for (const match of value.matchAll(/(['"])(.*?)\1/g))
				program.found(
					module,
					node.start + module.stylesOffset,
					match[2].replace(/\\[0-9a-f]{1,6}\s?/gi, ''),
				)
		})
	// Tailwind writes generated text into class names: `before:content-['New']`.
	for (const match of module.source.matchAll(
		/content-\[(['"])((?:(?!\1).)*)\1\]/g,
	))
		program.found(module, match.index, match[2])
	for (const ast of module.asts)
		if (isApi(module.file)) traceApi(ast, program)
		else traceWeb(ast, program)
}

const spreadNames = [
	'title',
	'label',
	'description',
	'message',
	'text',
	'alt',
	'placeholder',
	'summary',
	'caption',
	'hint',
	'tip',
	'heading',
	'aria-label',
	'aria-description',
	'aria-roledescription',
	'aria-valuetext',
]
function spreadCopy(node, program) {
	for (const name of spreadNames) program.trace(node, [name])
	const written = unwrap(node)
	if (ts.isObjectLiteralExpression(written))
		for (const item of written.properties)
			if (item.name && copyAttribute(keyName(item.name) ?? ''))
				program.trace(written, [keyName(item.name)])
}

function unwrap(node) {
	while (
		ts.isParenthesizedExpression(node) ||
		ts.isAsExpression(node) ||
		ts.isSatisfiesExpression(node) ||
		ts.isNonNullExpression(node)
	)
		node = node.expression
	return node
}

function each(node, visit) {
	visit(node)
	ts.forEachChild(node, (child) => each(child, visit))
}

function traceWeb(ast, program) {
	each(ast, (node) => {
		if (ts.isCallExpression(node)) {
			const name = nameOf(node.expression)
			if (
				['setAttribute', 'setAttributeNS'].includes(name) &&
				ts.isPropertyAccessExpression(node.expression)
			) {
				const [attribute, value] = node.arguments.slice(-2)
				if (
					value &&
					(!ts.isStringLiteralLike(attribute) || copyAttribute(attribute.text))
				)
					program.trace(value, [])
			}
			if (Object.hasOwn(shownBy, name))
				for (const index of shownBy[name])
					if (node.arguments[index]) program.trace(node.arguments[index], [])
		}
		if (
			(ts.isPropertyAssignment(node) ||
				ts.isShorthandPropertyAssignment(node)) &&
			copyName(keyName(node.name) ?? '')
		)
			program.trace(
				ts.isPropertyAssignment(node) ? node.initializer : node.name,
				[],
			)
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= K.FirstAssignment &&
			node.operatorToken.kind <= K.LastAssignment &&
			(ts.isPropertyAccessExpression(node.left) ||
				ts.isElementAccessExpression(node.left)) &&
			copyName(nameOf(node.left) ?? '')
		)
			program.trace(node.right, [])
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === K.SuperKeyword &&
			node.arguments.length &&
			/Error$/.test(classOf(node)?.name?.text ?? '')
		)
			program.trace(node.arguments[0], [])
		if (ts.isNewExpression(node) && node.arguments?.length) {
			const name = nameOf(node.expression) ?? ''
			// Built-in errors are for developers; the app's own carry copy.
			if (
				/Error$/.test(name) &&
				!builtInErrors.has(name) &&
				!program.ownError(name)
			)
				program.trace(node.arguments[0], [])
			if (name === 'Notification') program.trace(node.arguments[0], [])
		}
	})
}

const builtInErrors = new Set([
	'Error',
	'TypeError',
	'RangeError',
	'SyntaxError',
	'ReferenceError',
	'EvalError',
	'URIError',
	'AggregateError',
])

/** Email and push fields and markup are what the API shows a reader. */
function traceApi(ast, program) {
	const delivered = deliveredBy(ast.module.file)
	each(ast, (node) => {
		if (ts.isTaggedTemplateExpression(node) && nameOf(node.tag) === 'markup')
			program.trace(node, [])
		// It makes the title and snippet of a social Post, which readers see.
		if (
			ts.isCallExpression(node) &&
			nameOf(node.expression) === 'shortPostText'
		)
			program.trace(node.arguments[0], [])
		if (
			(ts.isTemplateExpression(node) || ts.isStringLiteralLike(node)) &&
			!ts.isTaggedTemplateExpression(node.parent) &&
			/<\/?[a-z][^<>]*>/i.test(node.getText()) &&
			!technicalUse(node, true, program)
		)
			program.show(node)
		if (
			(ts.isPropertyAssignment(node) ||
				ts.isShorthandPropertyAssignment(node)) &&
			delivered.includes(keyName(node.name))
		)
			program.trace(
				ts.isPropertyAssignment(node) ? node.initializer : node.name,
				[],
			)
	})
}

function classOf(node) {
	while (node && !ts.isClassLike(node)) node = node.parent
	return node
}

function nameOf(node) {
	node = unwrap(node)
	if (ts.isIdentifier(node)) return node.text
	if (ts.isPropertyAccessExpression(node)) return node.name.text
	if (ts.isElementAccessExpression(node))
		return keyName(node.argumentExpression)
	return undefined
}

/** Values of `KeyboardEvent.key`: code that looks like capitalized words. */
const keyNames = new Set(
	'Shift Control Alt Meta Dead Unidentified Process Escape Space Enter Tab Backspace Delete Home End Insert'.split(
		' ',
	),
)

/** Whether a string reads like something written for people. */
export function readsLikeCopy(value) {
	const text = (/<[a-z!?/]/i.test(value) ? htmlText(value) : value).trim()
	if (!textual(text) || keyNames.has(text)) return false
	// Addresses, paths, selectors and metric descriptions.
	if (/^(?:[a-z][\w+.-]*:|\/|\.{1,2}\/|#|@|\[|--)\S*$/i.test(text)) return false
	if (/^# (?:HELP|TYPE) /.test(text)) return false
	// CSS: `translate(…)`, `(hover: hover)`, `opacity: 1;`.
	if (/^[a-z-]+\(.*\)$|^\([\w-]+:|^[a-z-]+:.*;$/s.test(text)) return false
	if (/^[^\s\p{L}]*\p{Lu}\p{Ll}+(?:[’'-]\p{L}+)*[.!?…:]*$/u.test(text))
		return true
	if (/\p{L}(?:…|\.\.\.)$/u.test(text)) return true
	if (/[^\p{ASCII}]/u.test(text.replace(/[^\p{L}]/gu, ''))) return true
	const words = text.split(/\s+/)
	if (words.length < 2) return false
	const plain = words.filter((word) =>
		/^[("“‘']*\p{L}+(?:[’'-]\p{L}+)*[)"”’',.;:!?…]*$/u.test(word),
	)
	const code = words.some((word) =>
		/[[\]{}=<>]|^[\w-]+:[\w-]|^-?[a-z]+(?:-[a-z0-9./]+)+$/.test(word),
	)
	// Code or a class list, unless it is written as a sentence.
	if (code)
		return (
			plain.length > words.length / 2 &&
			(/^\p{Lu}\p{Ll}/u.test(text) || /\p{L}[.!?…]$/u.test(text))
		)
	return plain.length >= 2 && plain.some((word) => /\p{L}{3}/u.test(word))
}

/** The nearest reason a literal is not for readers, or undefined. */
function technicalUse(node, api, program) {
	let child = node
	let parent = node.parent
	let top = true
	while (parent) {
		if (
			ts.isTypeNode(parent) ||
			ts.isImportDeclaration(parent) ||
			ts.isExportDeclaration(parent)
		)
			return 'type or import'
		if (ts.isBinaryExpression(parent)) {
			const kind = parent.operatorToken.kind
			if (
				[
					K.EqualsEqualsToken,
					K.EqualsEqualsEqualsToken,
					K.ExclamationEqualsToken,
					K.ExclamationEqualsEqualsToken,
					K.InKeyword,
					K.LessThanToken,
					K.GreaterThanToken,
				].includes(kind)
			)
				return 'comparison'
		}
		if (ts.isCaseClause(parent) && parent.expression === child)
			return 'comparison'
		if (
			top &&
			(ts.isElementAccessExpression(parent) ||
				ts.isComputedPropertyName(parent))
		)
			return 'key'
		if (
			(ts.isPropertyAssignment(parent) ||
				ts.isPropertySignature(parent) ||
				ts.isMethodDeclaration(parent)) &&
			parent.name === child
		)
			return 'key'
		if (ts.isNewExpression(parent) || ts.isCallExpression(parent)) {
			if (parent.expression !== child) {
				const name =
					parent.expression.kind === K.SuperKeyword
						? 'super'
						: (nameOf(parent.expression) ?? '')
				const callee = parent.expression.getText()
				if (
					name === 'setAttribute' &&
					ts.isStringLiteralLike(parent.arguments[0]) &&
					!copyAttribute(parent.arguments[0].text)
				)
					return 'attribute'
				// Exceptions and logs are for developers. In the web app only the
				// built-in errors are; its own errors are traced as copy.
				if (
					ts.isNewExpression(parent) &&
					/(?:Error|Exception)$/.test(name) &&
					(api || builtInErrors.has(name))
				)
					return 'exception'
				if (program.isDeveloperError(parent.expression)) return 'exception'
				if (
					/^console\.|(?:^|\.)log\??[.([]|^print$/.test(
						callee + (/log$/.test(callee) ? '(' : ''),
					)
				)
					return 'log'
				if (api) {
					if (name === 'super') return 'exception'
					if (ts.isNewExpression(parent) && ts.isThrowStatement(parent.parent))
						return 'exception'
					if (
						parent.arguments?.some((item) =>
							/(?:^|\.)log$/.test(item.getText()),
						)
					)
						return 'log'
				}
				if (
					[
						'querySelector',
						'querySelectorAll',
						'closest',
						'matches',
						'includes',
						'startsWith',
						'endsWith',
						'indexOf',
						'test',
						'match',
						'has',
						'getItem',
						'getAttribute',
						'removeAttribute',
						'hasAttribute',
						'DateTimeFormat',
						'NumberFormat',
						'addEventListener',
						'removeEventListener',
						'matchMedia',
						'query',
						'execute',
						'for',
					].includes(name)
				)
					return 'lookup'
			}
		}
		if (
			ts.isPropertyAssignment(parent) &&
			/-|^(?:colorScheme|CacheControl)$/.test(keyName(parent.name) ?? '')
		)
			return 'header or style'
		if (
			ts.isTaggedTemplateExpression(parent) &&
			/^sql\b/.test(parent.tag.getText())
		)
			return 'sql'
		if (
			parent.attribute === 'class' ||
			parent.attribute === 'style' ||
			parent.attribute === 'ClassDirective' ||
			child.attribute === 'class' ||
			child.attribute === 'style'
		)
			return 'style'
		if (!ts.isParenthesizedExpression(parent) && !ts.isAsExpression(parent))
			top = false
		if (ts.isStatement(parent) || isFunctionBoundary(parent)) return undefined
		child = parent
		parent = parent.parent
	}
	return undefined
}
const isFunctionBoundary = (node) => ts.isFunctionLike(node)

/** The constants and properties a literal is written in, nearest first. */
function holders(node) {
	const names = []
	for (let at = node.parent; at && !isFunctionBoundary(at); at = at.parent)
		if (
			(ts.isPropertyAssignment(at) || ts.isVariableDeclaration(at)) &&
			keyName(at.name) !== undefined
		)
			names.push(keyName(at.name))
	return names
}

/** Every literal that reads like copy, was not traced, and has no technical use. */
function unexplained(module, program) {
	const found = []
	for (const ast of module.asts)
		each(ast, (node) => {
			let value
			if (ts.isStringLiteralLike(node)) value = node.text
			else if (ts.isTemplateExpression(node))
				value = [
					node.head.text,
					...node.templateSpans.map((span) => span.literal.text),
				].join(' 0 ')
			else return
			const offset = node.getStart(ast) + ast.base
			if (program.reached.has(module.file + ':' + offset)) return
			if (
				!readsLikeCopy(value) ||
				technicalUse(node, isApi(module.file), program)
			)
				return
			found.push({
				module,
				offset,
				value: ts.isStringLiteralLike(node) ? node.text : node.getText(),
				rule: 'unlisted-text',
				within: holders(node),
			})
		})
	return found
}

/** `send({ message: error.message })`: an exception's English on its way to a reader. */
function rawErrors(module) {
	if (!module.file.startsWith('packages/api/src/api/')) return []
	const found = []
	for (const ast of module.asts)
		each(ast, (node) => {
			const caught = (item) =>
				/(?:^|\.)(?:e|err|error|cause|reason|failure)$/i.test(item.getText())
			if (
				(ts.isPropertyAccessExpression(node) &&
					node.name.text === 'message' &&
					caught(node.expression)) ||
				(ts.isCallExpression(node) &&
					node.expression.getText() === 'String' &&
					node.arguments.some(caught)) ||
				(ts.isTemplateSpan(node) && caught(node.expression))
			)
				found.push({
					module,
					offset: node.getStart(ast) + ast.base,
					value: node.getText(),
					rule: 'raw-error',
				})
		})
	return found
}

function position({
	module,
	offset,
	value,
	rule = 'inline-text',
	why,
	within,
}) {
	const preceding = module.source.slice(0, offset)
	return {
		file: module.file,
		line: preceding.split('\n').length,
		column: offset - preceding.lastIndexOf('\n'),
		rule,
		value,
		...(why ? { why } : {}),
		...(within?.length ? { within } : {}),
	}
}

/** The web app and the API are separate programs. */
function analyze(sources, explain) {
	const groups = [new Map(), new Map()]
	for (const [file, source] of sources)
		if (relevant(file)) groups[isApi(file) ? 1 : 0].set(file, source)
	return groups.flatMap((group, index) =>
		analyzeProgram(group, index === 1, explain),
	)
}

function analyzeProgram(sources, api, explain) {
	const modules = new Map()
	const findings = []
	const failed = (file, rule, error) =>
		findings.push({ file, line: 1, rule, value: error.message })
	for (const [file, source] of sources) {
		try {
			modules.set(file, readModule(file, source))
		} catch (error) {
			failed(file, 'parse-error', error)
		}
	}
	showStyledAttributes([...modules.values()])
	const program = new Program(modules, {
		trusted,
		// Between guesses, several words must read like copy; one word is kept. The
		// API holds far more code words than text, so there every guess must.
		unlikely: (value) => (api || /\s/.test(value)) && !readsLikeCopy(value),
	})
	for (const module of modules.values())
		try {
			traceSinks(module, program)
		} catch (error) {
			failed(module.file, 'analysis-error', error)
		}
	for (const item of program.reached.values())
		findings.push(
			position({
				...item,
				// In the API a guess is a lead, not proof that readers see it.
				rule: api && item.guess ? 'unlisted-text' : 'inline-text',
				within: item.node && holders(item.node),
				why: explain ? program.why(item) : undefined,
			}),
		)
	for (const module of modules.values())
		findings.push(
			...[...unexplained(module, program), ...rawErrors(module)].map(position),
		)
	return findings
}

/** `within` names the constant or property that holds operator-only text. */
const covers = (exception, item) =>
	item.file === exception.file &&
	item.rule === exception.rule &&
	(exception.within === undefined
		? item.value === exception.value
		: item.within?.includes(exception.within))

export function checkSources(
	sources,
	policy = { exceptions: [] },
	{ explain = false } = {},
) {
	if (
		!policy ||
		typeof policy !== 'object' ||
		Array.isArray(policy) ||
		!Array.isArray(policy.exceptions)
	)
		throw new Error(
			'Localization policy must be an object with an exceptions array.',
		)
	const findings = [...analyze(sources, explain), ...repeats(sources)]
	const unique = [
		...new Map(findings.map((item) => [JSON.stringify(item), item])).values(),
	]
	const exceptions = policy.exceptions ?? []
	for (const exception of exceptions) {
		if (
			typeof exception.file !== 'string' ||
			!['inline-text', 'unlisted-text', 'repeated-text'].includes(
				exception.rule,
			) ||
			(typeof exception.value === 'string') ===
				(typeof exception.within === 'string') ||
			typeof exception.reason !== 'string' ||
			exception.reason.trim().length < 20
		)
			throw new Error(
				'Localization exceptions require an exact file, an inline-text, unlisted-text or repeated-text rule, either a value or the name it is kept within, and a reason of at least 20 characters.',
			)
		const matches = unique.filter((item) => covers(exception, item))
		if (!matches.length)
			throw new Error(
				'Unused localization exception: ' +
					exception.file +
					': ' +
					(exception.value ?? exception.within),
			)
		if (exception.within === undefined && matches.length !== 1)
			throw new Error(
				'Localization exception must match exactly one occurrence: ' +
					exception.file +
					': ' +
					(exception.value ?? exception.within),
			)
	}
	if (
		new Set(
			exceptions.map((item) =>
				JSON.stringify([item.file, item.rule, item.value, item.within]),
			),
		).size !== exceptions.length
	)
		throw new Error('Duplicate localization exception.')
	return unique.filter(
		(item) => !exceptions.some((exception) => covers(exception, item)),
	)
}

export function checkSource(file, source, policy) {
	return checkSources(new Map([[file, source]]), policy)
}

/** The checked files of a checkout, or of its index with `staged`. */
export function readSources({ cwd = process.cwd(), staged = false } = {}) {
	const git = (...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024,
		})
	const files = git('ls-files', '-z').split('\0').filter(Boolean)
	if (!staged)
		files.push(
			...git('ls-files', '--others', '--exclude-standard', '-z')
				.split('\0')
				.filter(Boolean),
		)
	const wanted = [...new Set(files)].filter(
		(file) =>
			relevant(file) || isTest(file) || trusted(file) || file === policyPath,
	)
	if (!staged)
		return new Map(
			wanted
				.filter((file) => fs.existsSync(path.join(cwd, file)))
				.map((file) => [file, fs.readFileSync(path.join(cwd, file), 'utf8')]),
		)
	// One process for the whole index: one per file made every commit wait.
	const output = execFileSync('git', ['cat-file', '--batch'], {
		cwd,
		input: wanted.map((file) => `:${file}\n`).join(''),
		maxBuffer: 256 * 1024 * 1024,
	})
	const sources = new Map()
	let at = 0
	for (const file of wanted) {
		const headerEnd = output.indexOf(10, at)
		const header = output.toString('utf8', at, headerEnd)
		const size = Number(header.match(/ blob (\d+)$/)?.[1] ?? NaN)
		if (Number.isNaN(size)) throw new Error(`Cannot read ${file}: ${header}`)
		sources.set(
			file,
			output.toString('utf8', headerEnd + 1, headerEnd + 1 + size),
		)
		at = headerEnd + size + 2
	}
	return sources
}

export function scan({ explain = false, ...options } = {}) {
	const sources = readSources(options)
	const policy = sources.has(policyPath)
		? JSON.parse(sources.get(policyPath))
		: { exceptions: [] }
	sources.delete(policyPath)
	return checkSources(sources, policy, { explain })
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		const args = process.argv.slice(2)
		if (args.some((arg) => !['--staged', '--why'].includes(arg)))
			throw new Error('Usage: localization-check.mjs [--staged] [--why]')
		const findings = scan({
			staged: args.includes('--staged'),
			explain: args.includes('--why'),
		})
		for (const item of findings) {
			console.error(
				`${item.file}:${item.line} [${item.rule}] ${JSON.stringify(item.value)}${item.use ? ` → use ${item.use}` : ''}`,
			)
			for (const step of item.why ?? []) console.error('    ' + step)
		}
		console.log(`Localization: ${findings.length} violation(s)`)
		if (findings.length) process.exitCode = 1
	} catch (error) {
		console.error('Localization check failed: ' + error.message)
		process.exitCode = 2
	}
}
