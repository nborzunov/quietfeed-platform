/*
 * Finds tests that repeat catalog text instead of reading it from the catalog.
 *
 * Every message becomes a pattern: a function is called with stand-ins, so
 * `m.openPost(title)` also finds 'Open post: Tools', `Open post: ${title}` and
 * /^Open post:/. Test names, object keys and pressed keys are not text a test
 * looks for.
 */
import vm from 'node:vm'
import { ts } from './localization-trace.mjs'

const webCatalog = 'packages/web/src/lib/i18n/en.ts'
const apiCatalog = 'packages/api/src/infrastructure/i18n/en.ts'

export const isTest = (file) =>
	/^tests\/.*\.ts$/.test(file) ||
	/^packages\/(?:web|api)\/src\/.*\.(?:test|spec)\.ts$/.test(file) ||
	/^packages\/api\/src\/test\/.*\.ts$/.test(file)

/** The catalogs whose text a test file can meet. */
const catalogsOf = (file) =>
	file.startsWith('packages/web/')
		? [webCatalog]
		: file.startsWith('packages/api/')
			? [apiCatalog]
			: [webCatalog, apiCatalog]

const HOLE = '\u0001'
const COUNT_HOLE = '\u0002'
const holes = /[\u0001\u0002]/
/** A count no message mentions, so its digits can be found again. */
const COUNT = 7777

const normal = (text) =>
	text
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/…/g, '...')
		.replace(/\s+/g, ' ')
		.trim()
const words = (text) => text.match(/\p{L}+(?:'\p{L}+)*/gu) ?? []
const letters = (text) => (text.match(/\p{L}/gu) ?? []).length
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** Arguments to try for one parameter, from its written type. */
function samples(type) {
	if (!type) return [HOLE]
	if (ts.isTypeOperatorNode(type)) return samples(type.type)
	if (ts.isArrayTypeNode(type))
		return samples(type.elementType).flatMap((item) => [[item], [item, item]])
	if (ts.isUnionTypeNode(type)) return type.types.flatMap(samples)
	if (ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal))
		return [type.literal.text]
	if (type.kind === ts.SyntaxKind.NumberKeyword) return [0, 1, COUNT]
	if (type.kind === ts.SyntaxKind.BooleanKeyword) return [true, false]
	return [HOLE]
}

/** Every message of a catalog: `{ key, text }`, with a hole for each value it is given. */
export function readMessages(file, source) {
	const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
	const js = ts.transpileModule(source, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ESNext,
		},
	}).outputText
	const exports = {}
	vm.runInNewContext(js, { exports }, { filename: file, timeout: 5000 })

	const functions = new Map()
	const visit = (node) => {
		if (ts.isFunctionLike(node) && node.parameters)
			functions.set(node.getStart(ast), node)
		ts.forEachChild(node, visit)
	}
	visit(ast)
	const bySource = [...functions.values()]
	const named = new Map()
	for (const statement of ast.statements)
		if (ts.isVariableStatement(statement))
			for (const item of statement.declarationList.declarations)
				if (item.initializer && ts.isFunctionLike(item.initializer))
					named.set(item.name.getText(ast), item.initializer)

	/** The function written at a catalog path, for its parameter types. */
	const written = (path) => {
		let node = ast.statements
			.filter(ts.isVariableStatement)
			.flatMap((item) => [...item.declarationList.declarations])
			.find((item) => item.name.getText(ast) === 'messages')?.initializer
		for (const step of path) {
			while (
				node &&
				(ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
			)
				node = node.expression
			if (!node) return undefined
			if (ts.isArrayLiteralExpression(node)) node = node.elements[step]
			else {
				const item = node.properties?.find(
					(entry) =>
						entry.name &&
						(entry.name.text ?? entry.name.getText(ast)) === String(step),
				)
				node = item?.initializer ?? (item && named.get(String(step)))
			}
		}
		if (node && ts.isIdentifier(node)) node = named.get(node.text)
		return bySource.includes(node) ? node : undefined
	}

	const messages = []
	const add = (path, text) =>
		messages.push({ key: keyOf(path), text: normal(text) })
	const walk = (value, path) => {
		if (typeof value === 'string') add(path, value)
		else if (typeof value === 'function') {
			const node = written(path)
			if (!node) throw new Error(`Cannot read the message ${keyOf(path)}`)
			let calls = [[]]
			for (const parameter of node.parameters)
				calls = calls.flatMap((call) =>
					samples(parameter.type).map((item) => [...call, item]),
				)
			for (const text of new Set(calls.map((call) => String(value(...call)))))
				add(path, text.replaceAll(String(COUNT), COUNT_HOLE))
		} else if (value && typeof value === 'object')
			for (const step of Object.keys(value)) walk(value[step], [...path, step])
	}
	walk(exports.messages, [])
	return messages
}

const keyOf = (path) =>
	'm' +
	path
		.map((step) =>
			/^\d+$/.test(step)
				? `[${step}]`
				: /^[A-Za-z_$][\w$]*$/.test(step)
					? `.${step}`
					: `['${step}']`,
		)
		.join('')

/** Looks text up among messages. */
function index(messages) {
	const whole = new Map()
	const filled = []
	const pieces = new Map()
	const long = []
	for (const { key, text } of messages) {
		const parts = text.split(holes)
		if (parts.length === 1) {
			if (letters(text) && !whole.has(text)) whole.set(text, key)
		} else {
			// `${a}, ${b}` alone would match anything.
			if (letters(parts.join('')) >= 4)
				filled.push({
					key,
					pattern: new RegExp(
						`^${escape(text).replaceAll(HOLE, '.+?').replaceAll(COUNT_HOLE, '\\d+')}$`,
					),
					size: letters(parts.join('')),
				})
			for (const part of parts.map(normal))
				// A lowercase word alone (`unread`) is code more often than text.
				if (
					letters(part) >= 4 &&
					(words(part).length > 1 || /^\P{L}*\p{Lu}/u.test(part)) &&
					!pieces.has(part)
				)
					pieces.set(part, key)
		}
		for (const part of parts)
			if (words(part).length >= 3)
				long.push({
					key,
					text: ` ${words(normal(part)).join(' ')} `.toLowerCase(),
				})
	}
	const phrases = [...whole, ...pieces]
		.map(([text, key]) => ({ text: ` ${words(text).join(' ')} `, key }))
		.filter((item) => words(item.text).length >= 2)
		.sort((a, b) => b.text.length - a.text.length)
	filled.sort((a, b) => b.size - a.size)
	return {
		/** The message this is, in full. */
		full: (text) =>
			whole.get(text) ?? filled.find((item) => item.pattern.test(text))?.key,
		/** The message this is a part of. */
		part: (text) => {
			const known = whole.get(text) ?? pieces.get(text)
			if (known) return known
			const list = words(text)
			// Two words are enough where a message begins ('Checking link').
			if (list.length === 2 && /^\p{Lu}/u.test(text))
				return [...whole].find(([item]) => item.startsWith(text))?.[1]
			if (list.length < 3) return undefined
			// The last word may be cut short.
			const wanted = ` ${list.join(' ')}`.toLowerCase()
			return long.find((item) => item.text.includes(wanted))?.key
		},
		/** A message inside longer text: 'Privacy policy: https://…', 'Video: 2'. */
		inside: (text) => {
			for (const piece of text.split(/[\d:·•|,.;<>()[\]"/—\n]+/)) {
				const label = piece.trim()
				if (
					/^\p{Lu}/u.test(label) &&
					letters(label) >= 3 &&
					!weekday.test(label) &&
					whole.has(label)
				)
					return whole.get(label)
			}
			const all = ` ${words(text).join(' ')} `
			return phrases.find((item) => {
				const at = all.indexOf(item.text)
				// 'Sign in required' is a sentence of its own, not the label 'Sign in'.
				return (
					at >= 0 &&
					(words(item.text).length > 2 ||
						!/^\p{Ll}/u.test(all.slice(at + item.text.length)))
				)
			})?.key
		},
	}
}

const called = (node) => {
	const target = node.expression
	return ts.isPropertyAccessExpression(target)
		? target.name.text
		: ts.isIdentifier(target)
			? target.text
			: ''
}
const root = (node) => {
	while (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node))
		node = node.expression
	return ts.isIdentifier(node) ? node.text : ''
}

/** Calls whose text is a name for people reading the test, or a key to press. */
const notText = (call) =>
	(['test', 'describe', 'it'].includes(root(call)) &&
		/^(?:test|describe|it|step|skip|only|fixme|fail|todo|slow)$/.test(
			called(call),
		)) ||
	/^(?:press|pressSequentially|down|up|locator|\$|evaluate)$/.test(called(call))

/** Playwright calls that look for text on the page. */
const queries = /^(?:getBy\w+|filter|to(?:Have|Contain)[A-Z]\w*)$/
/** Other calls that look for text or compare it. */
const looks =
	/^(?:to[A-Z]\w+|equal|deepEqual|strictEqual|match|doesNotMatch|ok|includes|startsWith|endsWith|indexOf|test|RegExp|exec)$/

/** What an assertion says when it fails: `assert.ok(value, 'why')`. */
const failureText = (call, argument) => {
	const place = call.arguments?.indexOf(argument) ?? -1
	const name = called(call)
	if (name === 'expect') return place > 0
	if (root(call) !== 'assert') return false
	return place > (/^(?:ok|assert|ifError|fail)$/.test(name) ? 0 : 1)
}

/** Values of `KeyboardEvent.key`, which some messages share. */
const pressed = new Set(
	'Shift Control Alt Meta Escape Space Enter Tab Backspace Delete Home End Insert'.split(
		' ',
	),
)
const weekday = /^(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/

/** What a literal is used for: `query` and `search` look for text; undefined is not checked. */
function use(node) {
	let child = node
	for (let at = node.parent; at; child = at, at = at.parent) {
		if (ts.isTypeNode(at) || ts.isImportDeclaration(at)) return undefined
		if (
			(ts.isPropertyAssignment(at) || ts.isElementAccessExpression(at)) &&
			(at.name === child || at.argumentExpression === child)
		)
			return undefined
		if (
			(ts.isCallExpression(at) || ts.isNewExpression(at)) &&
			at.expression !== child
		) {
			if (ts.isCallExpression(at) && notText(at)) {
				// `locator('p', { hasText })` looks for text; its selector doesn't.
				return called(at) === 'locator' && child !== at.arguments[0]
					? 'query'
					: undefined
			}
			if (failureText(at, child)) return undefined
			if (queries.test(called(at))) return 'query'
			return looks.test(called(at)) ? 'search' : 'other'
		}
		if (ts.isStatement(at) || ts.isFunctionLike(at)) return 'other'
	}
	return 'other'
}

/** The plain text inside a regular expression, split at its operators. */
function regexRuns(text) {
	const body = text.slice(1, text.lastIndexOf('/'))
	return body
		.replace(/\\s[*+]?/g, ' ')
		.replace(/\\[dwbDWBS][*+]?|\\n|\\u\{?[\da-f]+\}?/gi, HOLE)
		.replace(/\[(?:\\.|[^\]\\])*\][*+?]?|\.[*+]\??|[\w ,]\?/g, HOLE)
		.replace(/(?<!\\)[()^$|?*+{}]/g, HOLE)
		.replace(/\\(.)/g, '$1')
		.split(HOLE)
}

/** The places in tests where catalog text is written out again. */
export function repeats(sources) {
	const read = new Map()
	const messagesFor = (file) => {
		const wanted = catalogsOf(file).filter((catalog) => sources.has(catalog))
		const id = wanted.join()
		if (!read.has(id))
			read.set(
				id,
				index(
					wanted.flatMap((catalog) =>
						readMessages(catalog, sources.get(catalog)).map((message) =>
							// `tests/copy.ts` calls the API's catalog `emails`.
							catalog === apiCatalog && file.startsWith('tests/')
								? { ...message, key: message.key.replace(/^m/, 'emails') }
								: message,
						),
					),
				),
			)
		return read.get(id)
	}
	const found = []
	for (const [file, source] of sources) {
		if (!isTest(file)) continue
		const messages = messagesFor(file)
		const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
		const report = (node, value, key) =>
			found.push({
				file,
				line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
				column:
					ast.getLineAndCharacterOfPosition(node.getStart(ast)).character + 1,
				rule: 'repeated-text',
				value,
				use: key,
			})
		const visit = (node) => {
			if (ts.isStringLiteralLike(node)) {
				const how = use(node)
				const text = normal(node.text)
				// One word that nothing looks for on a page is often a fixture's name or
				// a key, except in browser tests, which pass labels around in tables.
				const data =
					how !== 'query' &&
					words(text).length < 2 &&
					(pressed.has(text) || (how === 'other' && !file.startsWith('tests/')))
				const key =
					how &&
					!data &&
					(messages.full(text) ??
						(how !== 'other' && (messages.part(text) ?? messages.inside(text))))
				if (key) report(node, node.text, key)
			} else if (ts.isTemplateExpression(node)) {
				const parts = [node.head, ...node.templateSpans.map((s) => s.literal)]
				const how = use(node)
				const key =
					how &&
					(messages.full(normal(parts.map((p) => p.text).join('0'))) ??
						parts
							.map((part) => normal(part.text))
							.filter((part) => letters(part) >= 4)
							.map(
								(part) =>
									messages.part(part) ??
									(how !== 'other' && messages.inside(part)),
							)
							.find(Boolean))
				if (key) report(node, node.getText(ast), key)
			} else if (ts.isRegularExpressionLiteral(node)) {
				const key =
					use(node) &&
					regexRuns(node.text)
						.map(normal)
						.filter((run) => letters(run) >= 3)
						// A written date, not the list of days in Settings.
						.filter((run) => !(weekday.test(run) && /\d/.test(node.text)))
						.map(
							(run) =>
								messages.full(run) ??
								messages.part(run) ??
								messages.inside(run),
						)
						.find(Boolean)
				if (key) report(node, node.text, key)
			}
			ts.forEachChild(node, visit)
		}
		visit(ast)
	}
	return found
}
