/*
 * Finds the authored text a program can display.
 *
 * Tracing runs backwards: from every place text is shown (markup, copy
 * attributes, `document.title`, email fields) to each literal that can reach
 * it, through variables, props, calls, callbacks, lookups and imports. Object
 * fields are matched by name across the whole program, so a value put into a
 * store in one file and shown from another is still found. Where the tracer
 * must guess, it follows more paths, not fewer.
 */
import path from 'node:path'
import { createRequire } from 'node:module'

const requireWeb = createRequire(
	new URL('../packages/web/package.json', import.meta.url),
)
const { parse } = requireWeb('svelte/compiler')
export const ts = requireWeb('typescript')
const K = ts.SyntaxKind

export const textual = (value) => /\p{L}/u.test(value)

/** The text a reader sees in a piece of HTML, without tags and entities. */
export function htmlText(value) {
	const shown = []
	const rest = value.replace(/<[^<>]*>?/g, (tag) => {
		for (const match of tag.matchAll(
			/\s(?:alt|title|aria-label|placeholder)="([^"]*)"/g,
		))
			shown.push(match[1])
		return ' '
	})
	return [rest, ...shown].join(' ').replace(/&(?:#\w+|\w+);/g, ' ')
}

const copyNames =
	/^(?:title|label|description|message|text|copy|alt|placeholder|summary|caption|hint|tip|tooltip|heading|subject|preheader|sourceName|textContent|innerText|innerHTML)$/
export const copyName = (name) =>
	copyNames.test(name) ||
	/(?:Title|Label|Description|Message|Text|Copy|Caption|Hint|Tooltip|Heading)$/.test(
		name,
	)
const ariaCopy = [
	'aria-label',
	'aria-description',
	'aria-roledescription',
	'aria-valuetext',
	'aria-placeholder',
	'aria-braillelabel',
	'aria-brailleroledescription',
]
export const copyAttribute = (name) => copyName(name) || ariaCopy.includes(name)

/** Any element of a list, or any value of a lookup map. */
const ANY = '*'
/** The result of calling the value. */
const CALL = '()'
/** The keys of an object. */
const KEYS = '#keys'
/** Longer paths only repeat what matching by field name already finds. */
const MAX_PATH = 4
const MAX_GUESS = 3
const RESOLVED = 2
const GUESSED = 1

const identity = new Set([
	'String',
	'$state',
	'$derived',
	'$state.raw',
	'$state.snapshot',
	'$bindable',
	'Object.freeze',
	'Object.seal',
	'Array.from',
	'Promise.resolve',
	'structuredClone',
	'writable',
	'readable',
	'readonly',
	'get',
	'fromStore',
	'toStore',
])
const returnsArgument = new Set(['$derived.by', 'untrack', 'useMemo'])
const sameList = new Set([
	'filter',
	'sort',
	'slice',
	'reverse',
	'toSorted',
	'toReversed',
	'values',
	'flat',
])
const oneOfList = new Set(['find', 'findLast', 'at', 'pop', 'shift', 'get'])
const sameString = new Set([
	'trim',
	'trimStart',
	'trimEnd',
	'toUpperCase',
	'toLowerCase',
	'toLocaleUpperCase',
	'toLocaleLowerCase',
	'normalize',
	'substring',
	'substr',
	'slice',
	'at',
	'charAt',
	'toString',
	'valueOf',
	'repeat',
])
const listCallbacks = new Set([
	'map',
	'flatMap',
	'forEach',
	'filter',
	'find',
	'findLast',
	'some',
	'every',
	'sort',
	'toSorted',
])

const builtInMethods = new Set(
	[String, Array, Number, Date, Promise, Map, Set, RegExp, Function]
		.flatMap((type) => Object.getOwnPropertyNames(type.prototype))
		// Words an app's own objects also use for methods that return text.
		.filter((name) => !['get', 'at', 'constructor'].includes(name)),
)

const isFunction = (node) =>
	ts.isFunctionLike(node) && node.kind !== K.FunctionType

function eachNode(node, visit) {
	visit(node)
	ts.forEachChild(node, (child) => eachNode(child, visit))
}
export function eachObject(value, visit) {
	if (!value || typeof value !== 'object') return
	if (Array.isArray(value)) {
		for (const item of value) eachObject(item, visit)
		return
	}
	visit(value)
	for (const [key, child] of Object.entries(value))
		if (key !== 'parent' && key !== 'metadata') eachObject(child, visit)
}

export function keyName(node) {
	if (!node) return undefined
	if (
		ts.isIdentifier(node) ||
		ts.isPrivateIdentifier(node) ||
		ts.isStringLiteralLike(node) ||
		ts.isNumericLiteral(node)
	)
		return node.text
	if (
		ts.isComputedPropertyName(node) &&
		ts.isStringLiteralLike(node.expression)
	)
		return node.expression.text
	return undefined
}

const calleeName = (expression) => {
	if (ts.isIdentifier(expression)) return expression.text
	if (ts.isPropertyAccessExpression(expression)) return expression.name.text
	if (ts.isElementAccessExpression(expression))
		return keyName(expression.argumentExpression)
	if (
		ts.isParenthesizedExpression(expression) ||
		ts.isNonNullExpression(expression)
	)
		return calleeName(expression.expression)
	return undefined
}

function parseTs(module, text, base, outer) {
	const ast = ts.createSourceFile(
		module.file + '.ts',
		text,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	)
	if (ast.parseDiagnostics.length)
		throw new Error(
			ts.flattenDiagnosticMessageText(
				ast.parseDiagnostics[0].messageText,
				'\n',
			),
		)
	ast.module = module
	ast.base = base
	ast.outer = outer
	ast.names = new Map()
	module.asts.push(ast)
	declareAll(ast)
	return ast
}

const isScope = (node) =>
	ts.isSourceFile(node) ||
	ts.isBlock(node) ||
	isFunction(node) ||
	ts.isForStatement(node) ||
	ts.isForOfStatement(node) ||
	ts.isForInStatement(node) ||
	ts.isCatchClause(node) ||
	ts.isCaseBlock(node) ||
	ts.isClassExpression(node) ||
	ts.isModuleBlock(node)

function scopeOf(node) {
	let scope = node.parent
	while (scope && !isScope(scope)) scope = scope.parent
	scope.names ??= new Map()
	return scope
}

const newBinding = (extra) => ({ flows: [], elements: [], ...extra })

/** Binds every name of a (possibly destructuring) pattern to `make(path)`. */
function bindPattern(name, names, make, prefix = []) {
	if (ts.isIdentifier(name)) {
		names.set(name.text, make(prefix, name))
		return
	}
	name.elements.forEach((element, index) => {
		if (!ts.isBindingElement(element)) return
		const step = ts.isArrayBindingPattern(name)
			? String(index)
			: (keyName(element.propertyName ?? element.name) ?? ANY)
		bindPattern(
			element.name,
			names,
			(at, node) => {
				const bound = make(at, node)
				if (
					element.initializer &&
					at.length ===
						(element.dotDotDotToken ? prefix.length : prefix.length + 1)
				)
					bound.flows.push({ node: element.initializer, path: [] })
				return bound
			},
			element.dotDotDotToken ? prefix : [...prefix, step],
		)
	})
}

function declareAll(ast) {
	eachNode(ast, (node) => {
		if (ts.isVariableDeclaration(node)) {
			const loop = node.parent.parent
			const source =
				node.initializer ??
				(ts.isForOfStatement(loop) ? loop.expression : undefined)
			const each = !node.initializer && ts.isForOfStatement(loop) ? [ANY] : []
			bindPattern(node.name, scopeOf(node).names, (at) =>
				newBinding({
					flows: source ? [{ node: source, path: [...each, ...at] }] : [],
				}),
			)
		} else if (ts.isParameter(node)) {
			const fn = node.parent
			if (!isFunction(fn)) return
			fn.names ??= new Map()
			const index = fn.parameters.indexOf(node)
			bindPattern(node.name, fn.names, (at) =>
				newBinding({
					flows: node.initializer ? [{ node: node.initializer, path: at }] : [],
					parameter: {
						fn,
						index,
						path: at,
						rest: Boolean(node.dotDotDotToken),
					},
				}),
			)
		} else if (
			(ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
			node.name
		)
			scopeOf(node).names.set(
				node.name.text,
				newBinding({ flows: [{ node, path: [] }] }),
			)
		else if (ts.isEnumDeclaration(node))
			scopeOf(node).names.set(
				node.name.text,
				newBinding({ flows: [{ node, path: [] }] }),
			)
		else if (ts.isImportDeclaration(node) && node.importClause) {
			const from = node.moduleSpecifier.text
			const add = (local, name) =>
				ast.names.set(local, newBinding({ imported: { from, name } }))
			const { name, namedBindings } = node.importClause
			if (name) add(name.text, 'default')
			if (namedBindings && ts.isNamespaceImport(namedBindings))
				add(namedBindings.name.text, '*')
			if (namedBindings && ts.isNamedImports(namedBindings))
				for (const item of namedBindings.elements)
					add(item.name.text, (item.propertyName ?? item.name).text)
		}
	})
}

const outerScope = (outer) => ({ names: new Map(), outer })

/** Shows `data-*` values that a style prints with `content: attr(…)`. */
export function showStyledAttributes(modules) {
	const printed = new Set()
	for (const { source } of modules)
		for (const [, name] of source.matchAll(/\battr\(\s*(data-[\w-]+)/g))
			printed.add(name)
	for (const module of modules)
		for (const item of module.dataAttributes ?? [])
			if (printed.has(item.name)) item.show()
}

/** Parses one file into TypeScript trees that share the file's offsets and scopes. */
export function readModule(file, source) {
	const module = { file, source, asts: [], markup: undefined, components: [] }
	if (file.endsWith('.css')) {
		module.styles = parse('<style>' + source + '</style>', { modern: true }).css
		module.stylesOffset = -7
		return module
	}
	if (!/\.(?:svelte|html)$/.test(file)) {
		module.script = parseTs(module, source, 0, undefined)
		return module
	}
	// SvelteKit's substitution markers are not displayed text and are not Svelte syntax.
	const input = source.replace(/%sveltekit\.[\w.]+%/g, (match) =>
		' '.repeat(match.length),
	)
	const root = parse(input, { modern: true })
	module.styles = root.css
	module.stylesOffset = 0
	const script = (block, outer) =>
		parseTs(
			module,
			source.slice(block.content.start, block.content.end),
			block.content.start,
			outer,
		)
	module.moduleScript = root.module ? script(root.module) : undefined
	module.script = root.instance
		? script(root.instance, module.moduleScript)
		: (module.moduleScript ?? outerScope())
	eachObject(root.fragment, (node) => {
		if (node.type !== 'RegularElement' || node.name !== 'script') return
		const type = node.attributes.find((item) => item.name === 'type')
		if (type && !/module|javascript/.test(JSON.stringify(type.value))) return
		for (const text of node.fragment?.nodes ?? [])
			if (text.type === 'Text')
				parseTs(
					module,
					source.slice(text.start, text.end),
					text.start,
					undefined,
				)
	})
	module.markup = root.fragment
	walkMarkup(module)
	return module
}

/** Turns markup into display sinks and scoped expressions. */
function walkMarkup(module) {
	const { source } = module
	module.shown = []
	module.texts = []
	module.expressions = []
	module.dataAttributes = []
	const expression = (node, scope) => {
		const raw = source.slice(node.start, node.end)
		const ast = parseTs(module, '(' + raw + ')', node.start - 1, scope)
		const parsed = ast.statements[0]?.expression
		if (!parsed) throw new Error('Cannot read the expression: ' + raw)
		module.expressions.push(parsed)
		return parsed
	}
	const pattern = (node, scope, flow) => {
		const raw = source.slice(node.start, node.end)
		const ast = parseTs(
			module,
			'((' + raw + ') => {})',
			node.start - 2,
			scope.outer,
		)
		const [parameter] = ast.statements[0].expression.expression.parameters
		bindPattern(parameter.name, scope.names, (at) =>
			newBinding({ flows: [{ node: flow.node, path: [...flow.path, ...at] }] }),
		)
	}
	const show = (node, scope, at = []) =>
		module.shown.push({ node: expression(node, scope), path: at })
	const parts = (value) =>
		value === true || !value ? [] : Array.isArray(value) ? value : [value]
	const showValue = (value, scope) => {
		for (const part of parts(value))
			if (part.type === 'Text')
				module.texts.push({ value: part.data, offset: part.start })
			else show(part.expression, scope)
	}
	const plain = (attributes, name) => {
		const found = attributes.find(
			(item) => item.type === 'Attribute' && item.name === name,
		)
		const [first] = parts(found?.value)
		return first?.type === 'Text' ? first.data : undefined
	}
	const element = (node, scope) => {
		const component =
			node.type === 'Component' || node.type === 'SvelteComponent'
		const usage = { name: node.name, scope, props: new Map(), spreads: [] }
		if (component) module.components.push(usage)
		const attributes = node.attributes ?? []
		const kind = plain(attributes, 'type')
		const metaName =
			plain(attributes, 'name') ?? plain(attributes, 'property') ?? ''
		const displayed = (name) =>
			copyAttribute(name) ||
			(!component &&
				node.name === 'input' &&
				name === 'value' &&
				['button', 'reset', 'submit'].includes(kind)) ||
			(!component &&
				node.name === 'meta' &&
				name === 'content' &&
				/^(?:description|application-name|apple-mobile-web-app-title|(?:og:|twitter:)(?:title|description|site_name|image:alt))$/.test(
					metaName,
				)) ||
			(!component && node.name === 'track' && name === 'label')
		for (const attribute of attributes) {
			if (attribute.type === 'Attribute') {
				if (attribute.name.startsWith('data-'))
					module.dataAttributes.push({
						name: attribute.name,
						show: () => showValue(attribute.value, scope),
					})
				if (displayed(attribute.name)) showValue(attribute.value, scope)
				const values = parts(attribute.value)
				if (component)
					usage.props.set(
						attribute.name,
						values.map((part) =>
							part.type === 'Text'
								? { text: part.data, offset: part.start }
								: { node: expression(part.expression, scope) },
						),
					)
				else if (!displayed(attribute.name))
					for (const part of values)
						if (part.type !== 'Text')
							expression(part.expression, scope).attribute = attribute.name
			} else if (attribute.type === 'SpreadAttribute') {
				const spread = expression(attribute.expression, scope)
				usage.spreads.push(spread)
				module.shown.push({ node: spread, copyFields: true })
			} else if (attribute.type === 'AttachTag')
				expression(attribute.expression, scope)
			else if (attribute.expression) {
				const parsed = expression(attribute.expression, scope)
				parsed.attribute = attribute.type
				if (component && attribute.type === 'BindDirective')
					usage.props.set(attribute.name, [{ node: parsed }])
				if (
					attribute.type === 'BindDirective' &&
					['textContent', 'innerText', 'innerHTML'].includes(attribute.name)
				)
					module.shown.push({ node: parsed, path: [] })
			}
		}
		if (node.expression) expression(node.expression, scope)
		if (node.tag && typeof node.tag === 'object') expression(node.tag, scope)
		fragment(node.fragment, scope)
	}
	const nested = (scope) => outerScope(scope)
	const fragment = (node, parent) => {
		if (!node) return
		const scope = nested(parent)
		// Snippets and `{@const}` are visible to the whole fragment.
		for (const child of node.nodes)
			if (child.type === 'SnippetBlock') {
				const raw = child.parameters.length
					? source.slice(child.parameters[0].start, child.parameters.at(-1).end)
					: ''
				const start = child.parameters[0]?.start ?? child.start
				const ast = parseTs(module, '((' + raw + ') => {})', start - 2, scope)
				const fn = ast.statements[0].expression.expression
				fn.snippetName = child.expression.name
				child.fn = fn
				scope.names.set(
					fn.snippetName,
					newBinding({ flows: [{ node: fn, path: [] }] }),
				)
			}
		for (const child of node.nodes) visit(child, scope)
	}
	const visit = (node, scope) => {
		switch (node.type) {
			case 'Text':
				module.texts.push({ value: node.data, offset: node.start })
				return
			case 'Comment':
				return
			case 'ExpressionTag':
			case 'HtmlTag':
				show(node.expression, scope)
				return
			case 'RenderTag':
				expression(node.expression, scope)
				return
			case 'AttachTag':
			case 'DebugTag':
				return
			case 'ConstTag':
			case 'DeclarationTag': {
				const { start, end } = node.declaration
				const ast = parseTs(module, source.slice(start, end), start, scope)
				for (const [name, bound] of ast.names) scope.names.set(name, bound)
				return
			}
			case 'IfBlock':
				expression(node.test, scope).ignored = true
				fragment(node.consequent, scope)
				fragment(node.alternate, scope)
				return
			case 'KeyBlock':
				expression(node.expression, scope).ignored = true
				fragment(node.fragment, scope)
				return
			case 'EachBlock': {
				const list = expression(node.expression, scope)
				const inner = nested(scope)
				if (node.context)
					pattern(node.context, inner, { node: list, path: [ANY] })
				if (node.index) inner.names.set(node.index, newBinding())
				if (node.key) expression(node.key, inner).ignored = true
				fragment(node.body, inner)
				fragment(node.fallback, scope)
				return
			}
			case 'AwaitBlock': {
				const promise = expression(node.expression, scope)
				fragment(node.pending, scope)
				const then = nested(scope)
				if (node.value) pattern(node.value, then, { node: promise, path: [] })
				fragment(node.then, then)
				const failed = nested(scope)
				if (node.error)
					pattern(node.error, failed, { node: promise, path: ['#error'] })
				fragment(node.catch, failed)
				return
			}
			case 'SnippetBlock':
				// The parameters live in the snippet's function scope.
				fragment(node.body, node.fn)
				return
			case 'RegularElement':
				if (node.name === 'script' || node.name === 'style') return
				element(node, scope)
				return
			case 'Component':
			case 'SvelteComponent':
			case 'SvelteElement':
			case 'SvelteHead':
			case 'SvelteWindow':
			case 'SvelteDocument':
			case 'SvelteBody':
			case 'SvelteBoundary':
			case 'SvelteFragment':
			case 'SvelteSelf':
			case 'SvelteOptions':
			case 'TitleElement':
			case 'SlotElement':
				element(node, scope)
				return
			default:
				// A new kind of markup could show text: stop instead of skipping it.
				throw new Error('Unknown markup: ' + node.type)
		}
	}
	fragment(module.markup, module.script)
}

/** Everything the tracer knows about a set of files. */
export class Program {
	constructor(modules, { trusted, unlikely = () => false }) {
		this.modules = modules
		this.trusted = trusted
		this.unlikely = unlikely
		this.fields = new Map()
		/** Words used as code, and names compared with them. */
		this.tokens = new Set()
		this.compared = []
		/** Error classes of the program that have a constructor. */
		this.errorClasses = new Set()
		this.calls = new Map()
		this.usages = new Map()
		this.reached = new Map()
		this.seen = new Map()
		this.queue = []
		this.guesses = []
		this.guess = false
		this.current = undefined
		this.running = false
		for (const module of modules.values())
			for (const ast of module.asts) this.index(ast)
		for (const name of this.compared)
			for (const item of this.valuesOf(name))
				if (item.node && ts.isStringLiteralLike(item.node))
					this.tokens.add(item.node.text)
		for (const module of modules.values())
			for (const usage of module.components) {
				const target = this.componentModule(usage)
				if (!target) continue
				if (!this.usages.has(target)) this.usages.set(target, [])
				this.usages.get(target).push(usage)
			}
	}

	index(ast) {
		const field = (name, node, at = []) => {
			if (name === undefined) return
			if (!this.fields.has(name)) this.fields.set(name, [])
			this.fields.get(name).push({ node, path: at })
		}
		eachNode(ast, (node) => {
			if (
				ts.isConstructorDeclaration(node) &&
				node.parent.name &&
				/Error$/.test(node.parent.name.text)
			)
				this.errorClasses.add(node.parent.name.text)
			if (
				ts.isBinaryExpression(node) &&
				comparisons.has(node.operatorToken.kind)
			)
				this.compared.push(...[node.left, node.right].filter(ts.isIdentifier))
			if (ts.isStringLiteralLike(node) && isTokenUse(node))
				this.tokens.add(node.text)
			if (
				(ts.isPropertyAssignment(node) || ts.isPropertySignature(node)) &&
				ts.isIdentifier(node.name)
			)
				this.tokens.add(node.name.text)
			if (ts.isPropertyAssignment(node)) {
				if (!isStyleObject(node.parent))
					field(keyName(node.name), node.initializer)
			} else if (ts.isShorthandPropertyAssignment(node))
				field(node.name.text, node.name)
			else if (ts.isPropertyDeclaration(node) && node.initializer)
				field(keyName(node.name), node.initializer)
			else if (ts.isMethodDeclaration(node)) field(keyName(node.name), node)
			else if (ts.isGetAccessor(node)) field(keyName(node.name), node, [CALL])
			else if (
				ts.isParameter(node) &&
				ts.isConstructorDeclaration(node.parent) &&
				node.modifiers?.length
			)
				field(keyName(node.name), node.name)
			else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
				const name =
					node.expression.kind === K.SuperKeyword
						? 'super'
						: calleeName(node.expression)
				if (!this.calls.has(name)) this.calls.set(name, [])
				this.calls.get(name).push(node)
				if (
					['push', 'unshift', 'add', 'set', 'splice', 'fill'].includes(name) &&
					ts.isPropertyAccessExpression(node.expression)
				) {
					const held = this.held(node.expression.expression)
					// `map.set(key, value)` holds the value; keys are read separately.
					const list = node.arguments ?? []
					held?.push(...(name === 'set' ? list.slice(-1) : list))
				}
				if (
					['set', 'update'].includes(name) &&
					node.arguments?.length === 1 &&
					ts.isPropertyAccessExpression(node.expression)
				) {
					// `store.set(value)`, `store.update((value) => next)`.
					const store = node.expression.expression
					const at = name === 'update' ? [CALL] : []
					if (ts.isIdentifier(store))
						this.lookup(store, store.text)?.flows.push({
							node: node.arguments[0],
							path: at,
						})
					else field(calleeName(store), node.arguments[0], at)
				}
				if (name === 'assign' && node.arguments.length > 1) {
					const [target, ...sources] = node.arguments
					if (ts.isIdentifier(target))
						for (const item of sources)
							this.lookup(target, target.text)?.flows.push({
								node: item,
								path: [],
							})
				}
			} else if (
				ts.isBinaryExpression(node) &&
				node.operatorToken.kind >= K.FirstAssignment &&
				node.operatorToken.kind <= K.LastAssignment
			)
				this.assign(node.left, node.right, [], field)
		})
	}

	assign(target, node, at, field) {
		if (ts.isParenthesizedExpression(target))
			this.assign(target.expression, node, at, field)
		else if (ts.isIdentifier(target))
			this.lookup(target, target.text)?.flows.push({ node, path: at })
		else if (ts.isPropertyAccessExpression(target)) {
			// `this.name = 'SomeError'` names a class for developers.
			const className =
				target.expression.kind === K.ThisKeyword && target.name.text === 'name'
			if (!className) field(target.name.text, node, at)
		} else if (ts.isElementAccessExpression(target)) {
			const name = keyName(target.argumentExpression)
			if (
				name !== undefined &&
				ts.isStringLiteralLike(target.argumentExpression)
			)
				field(name, node, at)
			this.held(target.expression)?.push(node)
		} else if (ts.isObjectLiteralExpression(target))
			for (const item of target.properties) {
				if (ts.isShorthandPropertyAssignment(item))
					this.assign(item.name, node, [...at, item.name.text], field)
				if (ts.isPropertyAssignment(item))
					this.assign(
						item.initializer,
						node,
						[...at, keyName(item.name) ?? ANY],
						field,
					)
			}
		else if (ts.isArrayLiteralExpression(target))
			target.elements.forEach((item, index) =>
				this.assign(item, node, [...at, String(index)], field),
			)
	}

	/** Where values put into a list or map held by `node` are kept. */
	held(node) {
		if (ts.isIdentifier(node)) return this.lookup(node, node.text)?.elements
		const name = calleeName(node)
		if (name === undefined || !ts.isPropertyAccessExpression(node)) return
		this.heldFields ??= new Map()
		if (!this.heldFields.has(name)) this.heldFields.set(name, [])
		return this.heldFields.get(name)
	}

	lookup(node, name) {
		// `$store` reads the store `store`.
		const names = /^\$[A-Za-z_]/.test(name) ? [name, name.slice(1)] : [name]
		for (const wanted of names) {
			let scope = node
			while (scope) {
				const found = scope.names?.get(wanted)
				if (found) return found
				scope = scope.parent ?? scope.outer
			}
		}
		return undefined
	}

	resolveModule(from, specifier) {
		let target
		if (specifier.startsWith('#lib/'))
			target = 'packages/web/src/lib/' + specifier.slice(5)
		else if (specifier === '#lib') target = 'packages/web/src/lib/index.ts'
		else if (specifier.startsWith('.'))
			target = path.posix.join(path.posix.dirname(from.file), specifier)
		else return undefined
		for (const candidate of [
			target,
			target.replace(/\.js$/, '.ts'),
			target + '.ts',
			target + '.js',
			target + '/index.ts',
		])
			if (this.trusted(candidate) || this.modules.has(candidate))
				return candidate
		return undefined
	}

	/** The values an import stands for, followed through re-exports. */
	exported(file, name, depth = 0) {
		const module = this.modules.get(file)
		if (!module || depth > 8) return []
		const found = []
		for (const ast of [module.script, module.moduleScript]) {
			if (!ast?.statements) continue
			for (const statement of ast.statements) {
				if (ts.isExportAssignment(statement) && name === 'default')
					found.push({ node: statement.expression, path: [] })
				if (
					name === 'default' &&
					statement.modifiers?.some((item) => item.kind === K.DefaultKeyword)
				)
					found.push({ node: statement, path: [] })
				if (!ts.isExportDeclaration(statement)) continue
				const from =
					statement.moduleSpecifier &&
					this.resolveModule(module, statement.moduleSpecifier.text)
				if (!statement.exportClause) {
					if (from) found.push(...this.exported(from, name, depth + 1))
				} else if (ts.isNamedExports(statement.exportClause))
					for (const item of statement.exportClause.elements) {
						if (item.name.text !== name) continue
						const local = (item.propertyName ?? item.name).text
						if (from) found.push(...this.exported(from, local, depth + 1))
						else {
							const binding = ast.names.get(local)
							if (binding) found.push({ binding, module, path: [] })
						}
					}
			}
			const binding = ast.names.get(name)
			if (binding && !binding.imported)
				found.push({ binding, module, path: [] })
		}
		return found
	}

	/** Whether an expression reads the message catalog. */
	fromCatalog(node, depth = 0) {
		while (
			ts.isPropertyAccessExpression(node) ||
			ts.isElementAccessExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isParenthesizedExpression(node) ||
			ts.isCallExpression(node)
		)
			node = node.expression
		if (!ts.isIdentifier(node) || depth > 6) return false
		const binding = this.lookup(node, node.text)
		if (binding?.imported) {
			const module = node.getSourceFile().module
			const target = this.resolveModule(module, binding.imported.from)
			return Boolean(target && this.trusted(target))
		}
		return Boolean(
			binding &&
			!binding.parameter &&
			binding.flows.length === 1 &&
			binding.flows[0].node.kind !== K.FunctionDeclaration &&
			this.fromCatalog(binding.flows[0].node, depth + 1),
		)
	}

	componentModule(usage) {
		const [name] = usage.name.split('.')
		const binding = this.lookup(usage.scope, name)
		if (!binding?.imported) return undefined
		const module = this.moduleOfScope(usage.scope)
		const file = this.resolveModule(module, binding.imported.from)
		if (!file) return undefined
		if (file.endsWith('.svelte')) return this.modules.get(file)
		// Re-exported from an index file.
		const target = this.modules.get(file)
		for (const ast of [target?.script])
			for (const statement of ast?.statements ?? [])
				if (
					ts.isExportDeclaration(statement) &&
					statement.moduleSpecifier &&
					statement.exportClause &&
					ts.isNamedExports(statement.exportClause) &&
					statement.exportClause.elements.some(
						(item) => item.name.text === binding.imported.name,
					)
				) {
					const from = this.resolveModule(
						target,
						statement.moduleSpecifier.text,
					)
					if (from) return this.modules.get(from)
				}
		return undefined
	}

	moduleOfScope(scope) {
		while (scope) {
			if (scope.module) return scope.module
			scope = scope.parent ?? scope.outer
		}
		return undefined
	}

	report(node, value) {
		// A request's key is no text, whichever other `headers` a guess came from.
		if (
			this.guess &&
			ts.isPropertyAssignment(node.parent) &&
			keyName(node.parent.name) === 'authorization'
		)
			return
		const ast = node.getSourceFile()
		this.found(ast.module, node.getStart(ast) + ast.base, value, node)
	}

	found(module, offset, value, node) {
		const plain = value.replace(/^`|`$/g, '')
		const fixed = (hasTags(plain) ? htmlText(plain) : plain)
			.replace(/\$\{[^}]*\}/g, ' ')
			.trim()
		if (!textual(fixed.replace(/&(?:#\w+|\w+);/g, ' '))) return
		// Links, paths, heading levels (`h2` as a component prop), attributes.
		const joined = plain.replace(/\$\{[^}]*\}/g, '0').trim()
		if (
			/^(?:[a-z][a-z+.-]*:\/\/|\/)\S*$/i.test(joined) ||
			// An address built from another: `${link}/rss`, but not `${price}/month`.
			(/^\$\{[^}]*(?:link|url|uri|href|origin|host|base)\}\//i.test(plain) &&
				!/\s/.test(joined)) ||
			/^h[1-6]$|^(?:\s*[\w-]+="[^"]*")+$|^<!\[CDATA\[/.test(joined)
		)
			return
		if (this.guess && (this.isToken(value) || this.unlikely(fixed))) return
		const key = module.file + ':' + offset
		if (!this.reached.has(key))
			this.reached.set(key, {
				module,
				offset,
				value,
				from: this.current,
				guess: this.guess,
				node,
			})
	}

	flow({ node, binding, path: prefix = [] }, at) {
		if (binding) this.bound(binding, [...prefix, ...at])
		else if (node) this.trace(node, [...prefix, ...at])
	}

	/**
	 * Whether a value is code: a word the program also uses as a type member,
	 * a compared value or a key, or a string shaped like an address or an id.
	 */
	isToken(value) {
		return (
			this.tokens.has(value) ||
			(!/\s/.test(value.replace(/\$\{[^}]*\}/g, '')) &&
				/[:/?=&#[\]_]|\p{L}-/u.test(value.replace(/\$\{[^}]*\}/g, '')))
		)
	}

	/** The steps from where a text is shown back to the text itself. */
	why(item) {
		const steps = []
		for (let step = item.from; step; step = step.from) {
			const ast = step.node.getSourceFile()
			const offset = step.node.getStart(ast) + ast.base
			const line = ast.module.source.slice(0, offset).split('\n').length
			const text = step.node.getText(ast).replace(/\s+/g, ' ').slice(0, 70)
			steps.push(
				`${ast.module.file}:${line} ${text} ${step.at.join('.')}`.trim(),
			)
		}
		return steps.reverse()
	}

	/** Whether this value still has to be followed at this path. */
	once(value, at) {
		if (at.length > (this.guess ? MAX_GUESS : MAX_PATH)) return false
		// Paths are shared between steps, so each is joined once.
		const key = (at.key ??= at.join('/'))
		let seen = this.seen.get(value)
		if (!seen) this.seen.set(value, (seen = new Map()))
		const before = seen.get(key)
		if (before === RESOLVED || (before === GUESSED && this.guess)) return false
		seen.set(key, this.guess ? GUESSED : RESOLVED)
		return true
	}

	bound(binding, at, module) {
		if (!this.once(binding, at)) return
		if (binding.imported) {
			const from = module ?? this.importers?.get(binding)
			const file = from && this.resolveModule(from, binding.imported.from)
			if (!file || this.trusted(file)) return
			if (binding.imported.name === '*') {
				if (at.length)
					for (const item of this.exported(file, at[0]))
						this.flow(item, at.slice(1))
				return
			}
			for (const item of this.exported(file, binding.imported.name))
				if (item.binding?.imported) this.bound(item.binding, at, item.module)
				else this.flow(item, at)
			return
		}
		for (const item of binding.flows) this.flow(item, at)
		if (at.length)
			for (const item of binding.elements) {
				this.trace(item, at.slice(1))
				if (at.length > 1) this.trace(item, at)
			}
		if (binding.parameter) this.parameter(binding.parameter, at)
	}

	/** What callers pass for one parameter. */
	parameter({ fn, index, path: prefix, rest }, at) {
		const full = [...prefix, ...at]
		const pass = (call) => {
			const list = call.arguments ?? []
			if (rest) {
				for (const item of list.slice(index)) this.trace(item, full.slice(1))
				return
			}
			const before = list.slice(0, index + 1).find(ts.isSpreadElement)
			if (before) this.trace(before.expression, [ANY, ...full])
			else if (list[index]) this.trace(list[index], full)
		}
		for (const call of this.callsOf(fn)) pass(call)
		// A callback: its arguments come from the list it runs over.
		const parent = fn.parent
		if (
			parent &&
			ts.isCallExpression(parent) &&
			parent.arguments.includes(fn) &&
			ts.isPropertyAccessExpression(parent.expression)
		) {
			const name = parent.expression.name.text
			const list = parent.expression.expression
			if (listCallbacks.has(name) && (index === 0 || /sort/i.test(name)))
				this.trace(list, [ANY, ...full])
			if (name === 'reduce' && index === 1) this.trace(list, [ANY, ...full])
			if (name === 'reduce' && index === 0) {
				if (parent.arguments[1]) this.trace(parent.arguments[1], full)
				this.trace(fn, [CALL, ...full])
			}
			if (name === 'then' && index === 0) this.trace(list, full)
			if (name === 'update' && index === 0) this.trace(list, full)
		}
		if (
			parent &&
			ts.isCallExpression(parent) &&
			ts.isIdentifier(parent.expression) &&
			parent.expression.text === 'derived' &&
			index === 0
		)
			this.trace(parent.arguments[0], full)
		if (
			parent &&
			ts.isCallExpression(parent) &&
			parent.expression.getText() === 'Array.from' &&
			index === 0
		)
			this.trace(parent.arguments[0], [ANY, ...full])
	}

	/** Every call that can run `fn`, by the names it is known under. */
	callsOf(fn) {
		if (fn.knownCalls) return fn.knownCalls
		const result = new Set()
		fn.knownCalls = result
		const byName = (name, binding) => {
			for (const call of this.calls.get(name) ?? []) {
				const callee = call.expression
				if (ts.isIdentifier(callee) && binding) {
					const found = this.lookup(callee, callee.text)
					if (found && found !== binding && !found.imported && !found.parameter)
						continue
				}
				result.add(call)
			}
		}
		if (fn.snippetName) {
			byName(fn.snippetName)
			return result
		}
		if (ts.isConstructorDeclaration(fn)) {
			const name = fn.parent.name?.text
			if (name) byName(name)
			for (const call of this.calls.get('super') ?? []) {
				let owner = call.parent
				while (owner && !ts.isClassLike(owner)) owner = owner.parent
				if (
					owner?.heritageClauses?.some((item) =>
						item.types.some((type) => type.expression.getText() === name),
					)
				)
					result.add(call)
			}
			return result
		}
		if (fn.name && keyName(fn.name) !== undefined)
			byName(
				keyName(fn.name),
				ts.isFunctionDeclaration(fn)
					? this.lookup(fn.parent, fn.name.text)
					: undefined,
			)
		let node = fn
		let parent = fn.parent
		while (
			parent &&
			(ts.isParenthesizedExpression(parent) ||
				ts.isAsExpression(parent) ||
				ts.isSatisfiesExpression(parent) ||
				ts.isConditionalExpression(parent) ||
				// `const f = $derived((x) => …)`, `useCallback(fn)` and other wrappers.
				(ts.isCallExpression(parent) && parent.arguments.includes(node)))
		) {
			if (ts.isCallExpression(parent)) {
				// The callee may run the callback under its own parameter's name.
				const position = parent.arguments.indexOf(node)
				for (const target of this.functionsNamed(parent.expression)) {
					const parameter = target.parameters[position]
					if (parameter && ts.isIdentifier(parameter.name))
						byName(parameter.name.text, target.names?.get(parameter.name.text))
				}
			}
			node = parent
			parent = parent.parent
		}
		if (
			parent &&
			ts.isVariableDeclaration(parent) &&
			ts.isIdentifier(parent.name)
		)
			byName(parent.name.text, this.lookup(parent, parent.name.text))
		if (
			parent &&
			(ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))
		)
			byName(keyName(parent.name))
		if (parent && ts.isBinaryExpression(parent)) byName(calleeName(parent.left))
		// An inline handler: `onpick={(name) => …}` runs as `onpick(name)`.
		for (const usages of this.usages.values())
			for (const usage of usages)
				for (const [name, values] of usage.props)
					if (values.some((item) => item.node && contains(item.node, fn)))
						byName(name)
		return result
	}

	/** Functions a callee expression can stand for, by declared name. */
	functionsNamed(callee) {
		const name = calleeName(callee)
		if (name === undefined) return []
		const found = []
		const collect = (node) => {
			while (
				node &&
				(ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
			)
				node = node.expression
			if (node && isFunction(node)) found.push(node)
		}
		if (ts.isIdentifier(callee)) {
			const binding = this.lookup(callee, name)
			for (const item of binding?.flows ?? []) collect(item.node)
			if (binding?.imported) {
				const module = callee.getSourceFile().module
				const file = this.resolveModule(module, binding.imported.from)
				if (file && !this.trusted(file))
					for (const item of this.exported(file, binding.imported.name))
						for (const flow of item.binding?.flows ?? [item]) collect(flow.node)
			}
		} else for (const item of this.fields.get(name) ?? []) collect(item.node)
		return found
	}

	/**
	 * Whether a call only raises an error for developers: the API's own error
	 * classes, and functions declared to return `never`.
	 */
	isDeveloperError(callee) {
		return this.functionsNamed(callee).some(
			(fn) => fn.type?.kind === K.NeverKeyword,
		)
	}

	/** Fields that no object literal spells out: props, namespaces, enums, errors. */
	special(node, at, depth = 0) {
		node = unwrapped(node)
		if (!node || depth > 6) return
		if (ts.isCallExpression(node)) {
			if (node.expression.getText() === '$props') this.props(node, at)
		} else if (ts.isEnumDeclaration(node)) {
			for (const item of node.members)
				if (item.initializer && keyName(item.name) === at[0])
					this.trace(item.initializer, at.slice(1))
		} else if (ts.isNewExpression(node)) this.construct(node, at)
		else if (ts.isIdentifier(node)) {
			const binding = this.lookup(node, node.text)
			if (binding?.imported?.name === '*')
				this.bound(binding, at, node.getSourceFile().module)
			for (const item of this.valuesOf(node))
				if (!item.path.length) this.special(item.node, at, depth + 1)
		}
	}

	/** The expressions a name is declared or assigned with, through imports. */
	valuesOf(node) {
		const binding = this.lookup(node, node.text)
		if (!binding) return []
		if (!binding.imported) return binding.flows
		const file = this.resolveModule(
			node.getSourceFile().module,
			binding.imported.from,
		)
		if (!file || this.trusted(file) || binding.imported.name === '*') return []
		return this.exported(file, binding.imported.name).flatMap(
			(item) => item.binding?.flows ?? (item.node ? [item] : []),
		)
	}

	field(name, at) {
		const known = this.fields.get(name) ?? this.heldFields?.get(name)
		if (!known) return
		const { guess } = this
		this.guess = true
		if (this.once(known, at)) this.namedFields(name, at)
		this.guess = guess
	}

	namedFields(name, at) {
		for (const item of this.fields.get(name) ?? []) this.flow(item, at)
		if (at.length)
			for (const item of this.heldFields?.get(name) ?? []) {
				this.trace(item, at.slice(1))
				if (at.length > 1) this.trace(item, at)
			}
	}

	/** Follows a value back to the literals it can hold. */
	trace(node, at) {
		if (!node || !this.once(node, at)) return
		const task = { node, at, from: this.current, guess: this.guess }
		;(this.guess ? this.guesses : this.queue).push(task)
		if (this.running) return
		this.running = true
		// Resolved paths first: a literal reached both ways counts as resolved.
		while ((this.current = this.queue.pop() ?? this.guesses.pop())) {
			this.guess = this.current.guess
			this.step(this.current.node, this.current.at)
		}
		this.guess = false
		this.running = false
	}

	/** One step back from an expression. */
	step(node, at) {
		if (at.length && isField(at[0])) {
			this.field(at[0], at.slice(1))
			// A guess matches fields by name only, which covers every object.
			if (this.guess) return this.special(node, at)
		}
		const go = (child, next = at) => this.trace(child, next)
		const [step, ...rest] = at

		if (ts.isStringLiteralLike(node)) {
			// A character or a `split` part of a string is still its text.
			if (at.every((item) => item === ANY)) this.report(node, node.text)
			return
		}
		if (ts.isTemplateExpression(node)) {
			if (hasTags(node.getText())) return this.markup(node, node)
			const text = [
				node.head.text,
				...node.templateSpans.map((span) => span.literal.text),
			].join('')
			if (textual(text)) this.report(node, node.getText())
			for (const span of node.templateSpans) go(span.expression, [])
			return
		}
		if (ts.isTaggedTemplateExpression(node)) {
			// Database expressions are code, whatever words they contain.
			if (/^sql\b/.test(node.tag.getText())) return
			if (calleeName(node.tag) !== 'markup') return go(node.template, [])
			this.markup(node, node.template)
			return
		}
		if (ts.isIdentifier(node)) {
			const binding = this.lookup(node, node.text)
			if (binding) this.bound(binding, at, node.getSourceFile().module)
			return
		}
		if (
			ts.isParenthesizedExpression(node) ||
			ts.isAsExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isTypeAssertionExpression(node) ||
			ts.isAwaitExpression(node) ||
			ts.isSpreadElement(node)
		)
			return go(node.expression)
		if (ts.isConditionalExpression(node)) {
			go(node.whenTrue)
			go(node.whenFalse)
			return
		}
		if (ts.isBinaryExpression(node)) {
			const kind = node.operatorToken.kind
			if (
				[K.PlusToken, K.BarBarToken, K.QuestionQuestionToken].includes(kind)
			) {
				go(node.left)
				go(node.right)
			} else if (
				[K.AmpersandAmpersandToken, K.CommaToken].includes(kind) ||
				(kind >= K.FirstAssignment && kind <= K.LastAssignment)
			)
				go(node.right)
			return
		}
		if (ts.isArrayLiteralExpression(node)) {
			// A list shown or joined shows its elements.
			if (!at.length) {
				for (const item of node.elements)
					ts.isSpreadElement(item) ? go(item.expression, [ANY]) : go(item, [])
				return
			}
			const spread = node.elements.some(ts.isSpreadElement)
			node.elements.forEach((item, index) => {
				if (ts.isSpreadElement(item)) go(item.expression, at)
				else if (
					step === ANY ||
					step === String(index) ||
					(spread && /^\d+$/.test(step))
				)
					go(item, rest)
			})
			return
		}
		if (ts.isObjectLiteralExpression(node)) {
			if (!at.length) return
			for (const item of node.properties) {
				if (ts.isSpreadAssignment(item)) {
					go(item.expression)
					continue
				}
				const name = keyName(item.name)
				if (step === KEYS) {
					if (name !== undefined) this.report(item.name, name)
					continue
				}
				if (step !== ANY && name !== undefined && name !== step) continue
				if (ts.isPropertyAssignment(item)) go(item.initializer, rest)
				else if (ts.isShorthandPropertyAssignment(item)) go(item.name, rest)
				else if (ts.isMethodDeclaration(item)) go(item, rest)
				else if (ts.isGetAccessor(item)) go(item, [CALL, ...rest])
			}
			return
		}
		if (ts.isEnumDeclaration(node)) {
			for (const item of node.members)
				if (item.initializer && (step === ANY || keyName(item.name) === step))
					go(item.initializer, rest)
			return
		}
		if (isFunction(node)) {
			if (step !== CALL || !node.body) return
			if (!ts.isBlock(node.body)) return go(node.body, rest)
			const returns = (child) => {
				if (ts.isReturnStatement(child) && child.expression)
					go(child.expression, rest)
				// A generator is shown through what it yields.
				if (ts.isYieldExpression(child) && child.expression)
					go(child.expression, rest[0] === ANY ? rest.slice(1) : rest)
				if (!isFunction(child)) ts.forEachChild(child, returns)
			}
			ts.forEachChild(node.body, returns)
			return
		}
		if (ts.isPropertyAccessExpression(node)) {
			if (this.fromCatalog(node)) return
			const name = node.name.text
			go(node.expression, [name, ...at])
			this.field(name, at)
			return
		}
		if (ts.isElementAccessExpression(node)) {
			if (this.fromCatalog(node)) return
			const key = node.argumentExpression
			if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) {
				go(node.expression, [key.text, ...at])
				if (ts.isStringLiteralLike(key)) this.field(key.text, at)
			} else go(node.expression, [ANY, ...at])
			return
		}
		if (ts.isNewExpression(node)) return this.construct(node, at)
		if (ts.isCallExpression(node)) return this.call(node, at)
	}

	/** Shows an HTML or XML template from outside the tracer. */
	show(template) {
		this.markup(template, template)
	}

	/** HTML or XML in a template: its text, and the values between its tags. */
	markup(node, template) {
		const spans = template.templateSpans ?? []
		const html = [
			template.head?.text ?? template.text,
			...spans.map((span) => span.literal.text),
		].join('\0')
		const shown = htmlText(html).replaceAll('\0', ' ').trim()
		if (textual(shown)) this.report(node, shown)
		for (const [index, span] of spans.entries()) {
			// A value inside a tag is an attribute, such as a link or a style.
			const before = html.split('\0', index + 1).join('\0')
			if (before.lastIndexOf('<') <= before.lastIndexOf('>'))
				this.trace(span.expression, [])
		}
	}

	/** The app's own error classes decide in `super(…)` what they say. */
	ownError(name) {
		return this.errorClasses.has(name)
	}

	construct(node, at) {
		const name = calleeName(node.expression)
		const [first] = node.arguments ?? []
		if (!first) return
		const [step, ...rest] = at
		if (name === 'Map' && at.length) {
			if (step === ANY || !Number.isNaN(Number(step)))
				this.trace(first, [ANY, '1', ...rest])
			if (step === KEYS) this.trace(first, [ANY, '0'])
		} else if (['Set', 'Array', 'Promise'].includes(name)) this.trace(first, at)
		else if (
			/Error$/.test(name ?? '') &&
			(step === 'message' || !at.length) &&
			!this.ownError(name)
		)
			this.trace(first, [])
		else if (['SafeHtml', 'String'].includes(name)) this.trace(first, [])
	}

	call(node, at) {
		const { expression, arguments: args } = node
		const go = (child, next = at) => this.trace(child, next)
		if (this.fromCatalog(expression)) {
			for (const item of args) go(item, [])
			return
		}
		const name = expression.getText().replace(/\s|\?/g, '')
		// `derived(a, (value, set) => …)`, `readable(first, (set) => …)`.
		if (['derived', 'readable', 'writable'].includes(name))
			this.setters(args[1], name === 'derived' ? 1 : 0, at)
		if (identity.has(name)) {
			if (args[0]) go(args[0])
			if (name === 'Array.from' && args[1])
				go(args[1], at[0] === ANY ? [CALL, ...at.slice(1)] : [CALL, ...at])
			if (args[0]) return
		}
		if (returnsArgument.has(name)) return go(args[0], [CALL, ...at])
		if (name === 'derived') return go(args.at(1), [CALL, ...at])
		if (name === 'getContext') {
			for (const item of this.calls.get('setContext') ?? [])
				go(item.arguments[1])
			return
		}
		if (name === '$props') return this.props(node, at)
		if (name === 'Promise.all') return go(args[0])
		if (name === 'Object.values') return go(args[0])
		if (name === 'Object.keys') return go(args[0], [KEYS])
		if (name === 'Object.fromEntries')
			return at.length ? go(args[0], [ANY, '1', ...at.slice(1)]) : undefined
		if (name === 'Object.assign') {
			for (const item of args) go(item)
			return
		}
		if (name === 'Object.entries') {
			if (at[1] === '0') go(args[0], [KEYS])
			else if (at.length) go(args[0], [ANY, ...at.slice(2)])
			return
		}
		if (ts.isPropertyAccessExpression(expression)) {
			const list = expression.expression
			const method = expression.name.text
			const inList = at.length ? at : [ANY]
			if (sameString.has(method) && !at.length) go(list, [])
			if (sameList.has(method))
				go(list, method === 'values' && !at.length ? [ANY] : at)
			if (oneOfList.has(method)) go(list, [ANY, ...at])
			if (method === 'keys') go(list, [KEYS])
			if (method === 'split') go(list, [])
			if (
				['concat', 'join', 'with', 'toSpliced', 'padStart', 'padEnd'].includes(
					method,
				)
			) {
				go(list, method === 'join' ? [ANY] : at)
				if (method !== 'padStart' && method !== 'padEnd')
					for (const item of args) go(item, method === 'join' ? [] : at)
			}
			if (['replace', 'replaceAll'].includes(method)) {
				go(list, [])
				if (args[1]) {
					go(args[1], [])
					go(args[1], [CALL])
				}
			}
			if (['map', 'flatMap'].includes(method))
				go(
					args[0],
					method === 'map' || !at.length
						? [CALL, ...inList.slice(1)]
						: [CALL, ...at],
				)
			if (method === 'flatMap') go(args[0], [CALL])
			if (method === 'reduce') {
				go(args[0], [CALL, ...at])
				if (args[1]) go(args[1])
			}
			if (method === 'then') {
				go(args[0], [CALL, ...at])
				if (args[1]) go(args[1], [CALL, ...at])
			}
			if (method === 'catch') {
				go(list)
				go(args[0], [CALL, ...at])
			}
			if (method === 'finally') go(list)
			if (['call', 'apply', 'bind'].includes(method))
				go(list, method === 'bind' ? at : [CALL, ...at])
			if (builtInMethods.has(method)) return
		}
		go(expression, [CALL, ...at])
	}

	/** Values a store's start function passes to its `set`. */
	setters(fn, position, at) {
		const parameter = fn && isFunction(fn) && fn.parameters[position]
		if (!parameter || !ts.isIdentifier(parameter.name)) return
		for (const call of this.calls.get(parameter.name.text) ?? [])
			if (contains(fn, call)) this.trace(call.arguments[0], at)
	}

	/** `$props()`: what every use of the component passes. */
	props(node, at) {
		const { module } = node.getSourceFile()
		const [name, ...rest] = at
		if (name === undefined) return
		for (const usage of this.usages.get(module) ?? []) {
			const values =
				name === ANY ? [...usage.props.values()].flat() : usage.props.get(name)
			for (const item of values ?? [])
				if (item.node) this.trace(item.node, rest)
				else if (!rest.length)
					this.found(this.moduleOfScope(usage.scope), item.offset, item.text)
			for (const spread of usage.spreads) this.trace(spread, at)
		}
	}
}

const comparisons = new Set([
	K.EqualsEqualsToken,
	K.EqualsEqualsEqualsToken,
	K.ExclamationEqualsToken,
	K.ExclamationEqualsEqualsToken,
	K.InKeyword,
])
/** A string used as code: a literal type, a compared value or a key. */
function isTokenUse(node) {
	const { parent } = node
	return (
		ts.isLiteralTypeNode(parent) ||
		ts.isCaseClause(parent) ||
		ts.isComputedPropertyName(parent) ||
		(ts.isElementAccessExpression(parent) &&
			parent.argumentExpression === node) ||
		((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) &&
			parent.name === node) ||
		(ts.isBinaryExpression(parent) &&
			comparisons.has(parent.operatorToken.kind))
	)
}

/** `Object.assign(node.style, { … })`. */
const isStyleObject = (node) =>
	ts.isCallExpression(node.parent) &&
	node.parent.expression.getText() === 'Object.assign' &&
	/\.style$/.test(node.parent.arguments[0].getText())

const hasTags = (value) => /<\/?[a-z][^<>]*>/i.test(value)

const isField = (step) =>
	step !== ANY && step !== CALL && step !== KEYS && !/^\d+$/.test(step)

function unwrapped(node) {
	while (
		node &&
		(ts.isParenthesizedExpression(node) ||
			ts.isAsExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isAwaitExpression(node))
	)
		node = node.expression
	return node
}

function contains(root, node) {
	let current = node
	while (current) {
		if (current === root) return true
		current = current.parent
	}
	return false
}
