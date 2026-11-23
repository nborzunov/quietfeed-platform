import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const requireWeb = createRequire(
	new URL('../packages/web/package.json', import.meta.url),
)
const { parse } = requireWeb('svelte/compiler')
const ts = requireWeb('typescript')
const extensions = /\.(?:svelte|html|css|[cm]?[jt]s)$/
const textual = (value) => /\p{L}/u.test(value)
const copyName = (name) =>
	/^(?:title|label|description|message|text|copy|alt|placeholder|summary|caption|hint|sourceName|textContent|innerText|innerHTML)$/.test(
		name,
	) || /(?:Title|Label|Description|Message|Text|Copy|Caption|Hint)$/.test(name)
const copyAttribute = (name) =>
	copyName(name) ||
	[
		'aria-label',
		'aria-description',
		'aria-roledescription',
		'aria-valuetext',
	].includes(name)
const trusted = (file) => file === 'packages/web/src/lib/i18n/en.ts'
const relevant = (file) =>
	file.startsWith('packages/web/src/') &&
	extensions.test(file) &&
	!/\.(?:test|spec)\.[cm]?[jt]s$/.test(file) &&
	!file.endsWith('.d.ts') &&
	!trusted(file) &&
	!file.startsWith('packages/web/src/lib/server/') &&
	file !== 'packages/web/src/env.ts'
const keyName = (node) =>
	node &&
	(ts.isIdentifier(node) ||
		ts.isStringLiteralLike(node) ||
		ts.isNumericLiteral(node))
		? node.text
		: undefined
const ref = (node, module, env = new Map()) => ({ node, module, env })

function eachTs(node, visit) {
	visit(node)
	ts.forEachChild(node, (child) => eachTs(child, visit))
}
function eachObject(value, visit) {
	if (!value || typeof value !== 'object') return
	if (Array.isArray(value)) {
		value.forEach((item) => eachObject(item, visit))
		return
	}
	visit(value)
	for (const [key, child] of Object.entries(value))
		if (key !== 'parent') eachObject(child, visit)
}

function makeModule(file, source) {
	const module = {
		file,
		source,
		bindings: [],
		scriptScopes: [],
		exports: new Map(),
		snippets: new Map(),
	}
	let script = source
	if (file.endsWith('.css')) {
		module.styles = parse('<style>' + source + '</style>', { modern: true }).css
		module.cssOffset = -7
		script = ''
	} else if (/\.(?:svelte|html)$/.test(file)) {
		// SvelteKit's substitution markers are not displayed text and are not Svelte syntax.
		const input = source.replace(/%sveltekit\.(?:head|body)%/g, (match) =>
			' '.repeat(match.length),
		)
		module.markup = parse(input, { modern: true })
		script = ' '.repeat(source.length)
		for (const block of [module.markup.module, module.markup.instance]) {
			if (!block) continue
			const { start, end } = block.content
			module.scriptScopes.push({
				start,
				end,
				context: block === module.markup.module ? 'module' : 'instance',
			})
			script =
				script.slice(0, start) + source.slice(start, end) + script.slice(end)
			// Separate independent script programs without shifting original offsets.
			script = script.slice(0, end) + ';\n' + script.slice(end + 2)
		}
		eachObject(module.markup.fragment, (node) => {
			if (node.type === 'RegularElement' && node.name === 'script')
				for (const text of node.fragment?.nodes ?? []) {
					if (text.type === 'Text')
						script =
							script.slice(0, text.start) +
							source.slice(text.start, text.end) +
							script.slice(text.end)
				}
		})
		module.styles = module.markup.css
	}
	module.ast = ts.createSourceFile(
		file + '.ts',
		script,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	)
	for (const region of module.scriptScopes)
		region.scope = {
			kind: ts.SyntaxKind.SourceFile,
			pos: region.start,
			end: region.end,
			context: region.context,
			getSourceFile: () => module.ast,
		}
	if (module.ast.parseDiagnostics.length)
		throw new Error(
			ts.flattenDiagnosticMessageText(
				module.ast.parseDiagnostics[0].messageText,
				'\n',
			),
		)
	const scope = (node) => {
		let parent = node.parent
		while (
			parent &&
			!ts.isBlock(parent) &&
			!ts.isSourceFile(parent) &&
			!ts.isFunctionLike(parent)
		)
			parent = parent.parent
		if (parent === module.ast)
			return (
				module.scriptScopes.find(
					(region) =>
						region.start <= node.getStart(module.ast) &&
						region.end >= node.getStart(module.ast),
				)?.scope ?? module.ast
			)
		return parent ?? module.ast
	}
	eachTs(module.ast, (node) => {
		if (
			ts.isExportDeclaration(node) &&
			node.exportClause &&
			ts.isNamedExports(node.exportClause)
		)
			for (const item of node.exportClause.elements)
				module.exports.set(
					item.name.text,
					item.propertyName?.text ?? item.name.text,
				)
		if (ts.isImportDeclaration(node) && node.importClause) {
			const from = node.moduleSpecifier.text
			const imported = (name, importedName) =>
				module.bindings.push({
					name,
					imported: { from, name: importedName },
					scope: scope(node),
				})
			if (node.importClause.name)
				imported(node.importClause.name.text, 'default')
			const bindings = node.importClause.namedBindings
			if (bindings && ts.isNamedImports(bindings))
				for (const binding of bindings.elements)
					imported(
						binding.name.text,
						binding.propertyName?.text ?? binding.name.text,
					)
			if (bindings && ts.isNamespaceImport(bindings))
				imported(bindings.name.text, '*')
		}
		if (
			(ts.isVariableDeclaration(node) ||
				ts.isBindingElement(node) ||
				ts.isParameter(node)) &&
			ts.isIdentifier(node.name)
		)
			module.bindings.push({
				name: node.name.text,
				value: node.initializer,
				scope: scope(node),
			})
		if (ts.isFunctionDeclaration(node) && node.name)
			module.bindings.push({
				name: node.name.text,
				value: node,
				scope: scope(node),
			})
	})
	eachTs(module.ast, (node) => {
		if (!ts.isBindingElement(node) || !ts.isIdentifier(node.name)) return
		let child = node
		const names = []
		while (ts.isBindingElement(child)) {
			if (!ts.isObjectBindingPattern(child.parent)) return
			names.unshift(keyName(child.propertyName ?? child.name))
			child = child.parent.parent
		}
		if (!child.initializer || names.some((name) => name === undefined)) return
		let valueRef = ref(child.initializer, module)
		for (const name of names)
			valueRef = { propertyOf: valueRef, property: name }
		if (node.initializer)
			valueRef = { alternatives: [valueRef, ref(node.initializer, module)] }
		module.bindings.push({ name: node.name.text, valueRef, scope: scope(node) })
	})
	eachTs(module.ast, (node) => {
		if (
			!ts.isBinaryExpression(node) ||
			node.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
			!ts.isIdentifier(node.left)
		)
			return
		const position = node.getStart(module.ast)
		const target = module.bindings
			.filter(
				(item) =>
					item.name === node.left.text &&
					item.scope.pos <= position &&
					item.scope.end >= position,
			)
			.sort(
				(a, b) => a.scope.end - a.scope.pos - (b.scope.end - b.scope.pos),
			)[0]
		if (target)
			module.bindings.push({
				name: target.name,
				scope: target.scope,
				value: node.right,
				assignment: true,
			})
	})
	if (module.markup)
		eachObject(module.markup.fragment, (node) => {
			if (node.type === 'SnippetBlock')
				module.snippets.set(node.expression.name, node)
		})
	return module
}

function importedModule(module, from, modules) {
	let target
	if (from.startsWith('#lib/')) target = 'packages/web/src/lib/' + from.slice(5)
	else if (from.startsWith('.'))
		target = path.posix.normalize(
			path.posix.join(path.posix.dirname(module.file), from),
		)
	else return undefined
	for (const candidate of [
		target,
		target.replace(/\.js$/, '.ts'),
		target + '.ts',
		target + '.js',
		target + '/index.ts',
	])
		if (modules.has(candidate)) return modules.get(candidate)
}

function localBindings(value, name) {
	const { module, node, env } = value
	const sourceFile = node.getSourceFile()
	const position = node.getStart(sourceFile)
	const context =
		sourceFile === module.ast
			? (module.scriptScopes.find(
					(region) => region.start <= position && region.end >= position,
				)?.context ?? 'instance')
			: 'instance'
	return module.bindings
		.filter(
			(item) =>
				item.name === name &&
				(item.scope.context
					? context === 'instance' || item.scope.context === 'module'
					: item.scope.getSourceFile() === sourceFile
						? item.scope.pos <= position && item.scope.end >= position
						: ts.isSourceFile(item.scope)),
		)
		.sort(
			(a, b) =>
				Number(ts.isSourceFile(a.scope)) - Number(ts.isSourceFile(b.scope)) ||
				Number(b.scope.context === context) -
					Number(a.scope.context === context) ||
				a.scope.end - a.scope.pos - (b.scope.end - b.scope.pos),
		)
}

function binding(value, name, modules) {
	const { module, node, env } = value
	if (env.has(name)) return env.get(name)
	const locals = localBindings(value, name)
	if (locals.length && !locals[0].imported) {
		const values = locals
			.filter(
				(item) =>
					item.scope === locals[0].scope && (item.value || item.valueRef),
			)
			.map(
				(item) =>
					item.valueRef ??
					ref(
						item.value,
						item.value.getSourceFile() === module.ast
							? (module.origin ?? module)
							: module,
						env,
					),
			)
		return values.length === 1 ? values[0] : { alternatives: values }
	}
	const imported = locals[0]?.imported
	if (!imported) return undefined
	const target = importedModule(module, imported.from, modules)
	if (!target || trusted(target.file)) return undefined
	if (imported.name === '*') return { namespace: target }
	const found = target.bindings.find(
		(item) =>
			item.name === (target.exports.get(imported.name) ?? imported.name) &&
			ts.isSourceFile(item.scope),
	)
	return found ? ref(found.value, target) : undefined
}

function unwrap(value, modules, seen = new Set()) {
	if (value?.propertyOf) {
		const values = properties(value.propertyOf, value.property, modules)
		return values.length === 1
			? unwrap(values[0], modules, seen)
			: { alternatives: values }
	}
	if (!value?.node || seen.has(value.node)) return value
	const node = value.node
	seen.add(node)
	if (ts.isIdentifier(node))
		return unwrap(binding(value, node.text, modules), modules, seen)
	if (
		ts.isParenthesizedExpression(node) ||
		ts.isAsExpression(node) ||
		ts.isSatisfiesExpression(node) ||
		ts.isNonNullExpression(node)
	)
		return unwrap(ref(node.expression, value.module, value.env), modules, seen)
	return value
}

function returnValues(value, modules) {
	const node = value.node
	if (!ts.isFunctionLike(node) || !node.body) return []
	if (!ts.isBlock(node.body)) return [ref(node.body, value.module, value.env)]
	const values = []
	const visit = (child) => {
		if (ts.isReturnStatement(child) && child.expression)
			values.push(ref(child.expression, value.module, value.env))
		else if (!ts.isFunctionLike(child)) ts.forEachChild(child, visit)
	}
	ts.forEachChild(node.body, visit)
	return values
}

function properties(value, property, modules, seen = new Set()) {
	value = unwrap(value, modules)
	if (!value) return []
	if (value.alternatives)
		return value.alternatives.flatMap((item) =>
			properties(item, property, modules, seen),
		)
	if (value.namespace) {
		const found = value.namespace.bindings.find(
			(item) =>
				item.name === (value.namespace.exports.get(property) ?? property) &&
				ts.isSourceFile(item.scope),
		)
		return found ? [ref(found.value, value.namespace)] : []
	}
	const { node, module, env } = value
	if (seen.has(node)) return []
	seen = new Set([...seen, node])
	if (ts.isObjectLiteralExpression(node)) {
		const values = []
		for (const item of node.properties) {
			if (ts.isSpreadAssignment(item))
				values.push(
					...properties(
						ref(item.expression, module, env),
						property,
						modules,
						seen,
					),
				)
			else if (keyName(item.name) === property) {
				if (ts.isPropertyAssignment(item))
					values.push(ref(item.initializer, module, env))
				if (ts.isShorthandPropertyAssignment(item))
					values.push(ref(item.name, module, env))
				if (ts.isMethodDeclaration(item)) values.push(ref(item, module, env))
			}
		}
		return values
	}
	if (ts.isArrayLiteralExpression(node) && /^\d+$/.test(property))
		return node.elements[Number(property)]
			? [ref(node.elements[Number(property)], module, env)]
			: []
	if (ts.isArrayLiteralExpression(node))
		return node.elements.flatMap((item) =>
			properties(
				ref(ts.isSpreadElement(item) ? item.expression : item, module, env),
				property,
				modules,
				seen,
			),
		)
	if (ts.isConditionalExpression(node))
		return [node.whenTrue, node.whenFalse].flatMap((item) =>
			properties(ref(item, module, env), property, modules, seen),
		)
	if (ts.isCallExpression(node))
		return callValues(value, modules).flatMap((item) =>
			properties(item, property, modules, seen),
		)
	return []
}

function callValues(value, modules) {
	const { node, module, env } = value
	const expression = node.expression
	let rootExpression = expression
	while (ts.isPropertyAccessExpression(rootExpression))
		rootExpression = rootExpression.expression
	if (ts.isIdentifier(rootExpression)) {
		const imported =
			!env.has(rootExpression.text) &&
			localBindings(value, rootExpression.text)[0]?.imported
		if (imported && imported.from.includes('/i18n/en'))
			return node.arguments.map((item) => ref(item, module, env))
	}
	if (
		ts.isIdentifier(expression) &&
		['$state', '$derived', 'String'].includes(expression.text)
	)
		return node.arguments.length ? [ref(node.arguments[0], module, env)] : []
	const direct = unwrap(ref(expression, module, env), modules)
	let functions = direct?.node && ts.isFunctionLike(direct.node) ? [direct] : []
	if (ts.isIdentifier(expression)) {
		const found = unwrap(binding(value, expression.text, modules), modules)
		if (found?.node) functions = [found]
	}
	if (ts.isPropertyAccessExpression(expression)) {
		if (
			ts.isIdentifier(expression.expression) &&
			['$derived', '$state'].includes(expression.expression.text) &&
			expression.name.text === 'by'
		) {
			const callback = node.arguments[0]
			if (callback && ts.isFunctionLike(callback))
				return returnValues(ref(callback, module, env), modules)
		}
		if (
			['find', 'filter', 'sort', 'slice', 'reverse', 'at'].includes(
				expression.name.text,
			)
		)
			return [ref(expression.expression, module, env)]
		if (
			[
				'trim',
				'trimStart',
				'trimEnd',
				'toUpperCase',
				'toLowerCase',
				'normalize',
				'substring',
				'substr',
				'split',
			].includes(expression.name.text)
		)
			return [ref(expression.expression, module, env)]
		if (['concat', 'join'].includes(expression.name.text))
			return [
				ref(expression.expression, module, env),
				...node.arguments.map((item) => ref(item, module, env)),
			]
		if (['replace', 'replaceAll'].includes(expression.name.text))
			return [
				ref(expression.expression, module, env),
				...node.arguments.slice(1).map((item) => ref(item, module, env)),
			]
		if (expression.name.text === 'map') {
			const callback = node.arguments[0]
			if (callback && ts.isArrowFunction(callback)) {
				const mapped = new Map(env)
				if (
					callback.parameters[0] &&
					ts.isIdentifier(callback.parameters[0].name)
				)
					mapped.set(
						callback.parameters[0].name.text,
						ref(expression.expression, module, env),
					)
				return returnValues(ref(callback, module, mapped), modules)
			}
		}
		functions = properties(
			ref(expression.expression, module, env),
			expression.name.text,
			modules,
		)
	}
	return functions.flatMap((fn) => {
		if (!ts.isFunctionLike(fn.node)) return []
		const parameters = new Map(fn.env)
		fn.node.parameters.forEach((parameter, index) => {
			if (!ts.isIdentifier(parameter.name)) return
			const argument = node.arguments[index]
			if (argument)
				parameters.set(parameter.name.text, ref(argument, module, env))
			else if (parameter.initializer)
				parameters.set(
					parameter.name.text,
					ref(parameter.initializer, fn.module, fn.env),
				)
		})
		return returnValues(ref(fn.node, fn.module, parameters), modules)
	})
}

function literals(value, modules, seen = new Set()) {
	value = unwrap(value, modules)
	if (value?.alternatives)
		return value.alternatives.flatMap((item) => literals(item, modules, seen))
	if (!value?.node || seen.has(value.node)) return []
	const { node, module, env } = value
	seen = new Set([...seen, node])
	const next = (child) => literals(ref(child, module, env), modules, seen)
	if (ts.isStringLiteralLike(node))
		return textual(node.text)
			? [{ module, offset: node.getStart(), value: node.text }]
			: []
	if (ts.isTemplateExpression(node)) {
		const text = [
			node.head.text,
			...node.templateSpans.map((span) => span.literal.text),
		].join('')
		return [
			...(textual(text)
				? [{ module, offset: node.getStart(), value: node.getText() }]
				: []),
			...node.templateSpans.flatMap((span) => next(span.expression)),
		]
	}
	if (ts.isConditionalExpression(node))
		return [...next(node.whenTrue), ...next(node.whenFalse)]
	if (ts.isBinaryExpression(node)) {
		if (
			[
				ts.SyntaxKind.PlusToken,
				ts.SyntaxKind.BarBarToken,
				ts.SyntaxKind.QuestionQuestionToken,
			].includes(node.operatorToken.kind)
		)
			return [...next(node.left), ...next(node.right)]
		if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
			return next(node.right)
		return []
	}
	if (ts.isCallExpression(node))
		return callValues(value, modules).flatMap((item) =>
			literals(item, modules, seen),
		)
	if (ts.isPropertyAccessExpression(node))
		return properties(
			ref(node.expression, module, env),
			node.name.text,
			modules,
		).flatMap((item) => literals(item, modules, seen))
	if (ts.isElementAccessExpression(node) && node.argumentExpression) {
		const property = keyName(node.argumentExpression)
		return property === undefined
			? []
			: properties(
					ref(node.expression, module, env),
					property,
					modules,
				).flatMap((item) => literals(item, modules, seen))
	}
	if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(next)
	return []
}

function expressionRef(node, module, env = new Map()) {
	const raw = module.source.slice(node.start, node.end)
	const ast = ts.createSourceFile(
		'expression.ts',
		'(' + raw + ')',
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	)
	if (ast.parseDiagnostics.length)
		throw new Error('Cannot parse display expression: ' + raw)
	const expression = ast.statements[0]?.expression
	if (!expression) throw new Error('Missing display expression: ' + raw)
	// Keep original source offsets for diagnostic locations even for synthetic expressions.
	const synthetic = {
		...module,
		bindings: [...module.bindings],
		origin: module.origin ?? module,
		expressionOffset: node.start - 1,
	}
	eachTs(ast, (child) => {
		if (
			!(ts.isVariableDeclaration(child) || ts.isFunctionDeclaration(child)) ||
			!child.name ||
			!ts.isIdentifier(child.name)
		)
			return
		let scope = child.parent
		while (
			scope &&
			!ts.isBlock(scope) &&
			!ts.isFunctionLike(scope) &&
			!ts.isSourceFile(scope)
		)
			scope = scope.parent
		const value = ts.isFunctionDeclaration(child) ? child : child.initializer
		if (value)
			synthetic.bindings.push({
				name: child.name.text,
				value,
				scope: scope ?? ast,
			})
	})
	return ref(expression, synthetic, env)
}

function bindMarkup(pattern, value, module, env) {
	if (!pattern) return
	if (pattern.type === 'Identifier') env.set(pattern.name, value)
	if (pattern.type === 'ObjectPattern')
		for (const property of pattern.properties) {
			if (property.type === 'Property')
				bindMarkup(
					property.value,
					{
						propertyOf: value,
						property: property.key.name ?? property.key.value,
					},
					module,
					env,
				)
		}
	if (pattern.type === 'ArrayPattern')
		pattern.elements.forEach((element, index) =>
			bindMarkup(
				element,
				{ propertyOf: value, property: String(index) },
				module,
				env,
			),
		)
	if (pattern.type === 'AssignmentPattern')
		bindMarkup(
			pattern.left,
			{ alternatives: [value, expressionRef(pattern.right, module, env)] },
			module,
			env,
		)
}

function findingsFor(module, modules) {
	const findings = []
	const add = (value, offset, owner = module) => {
		if (!textual(value)) return
		if (owner.expressionOffset !== undefined) offset += owner.expressionOffset
		const preceding = owner.source.slice(0, offset)
		findings.push({
			file: owner.file,
			line: preceding.split('\n').length,
			column: offset - preceding.lastIndexOf('\n'),
			rule: 'inline-text',
			value,
		})
	}
	const inspect = (value) =>
		literals(value, modules).forEach((item) =>
			add(item.value, item.offset, item.module),
		)
	const markup = (node, env = new Map()) => {
		if (!node || typeof node !== 'object') return
		if (Array.isArray(node)) {
			node.forEach((item) => markup(item, env))
			return
		}
		if (node.type === 'Text') {
			add(node.data, node.start)
			return
		}
		if (node.type === 'ExpressionTag' || node.type === 'HtmlTag') {
			inspect(expressionRef(node.expression, module, env))
			return
		}
		if (
			node.type === 'Script' ||
			node.type === 'StyleSheet' ||
			node.type === 'Comment'
		)
			return
		if (
			node.type === 'RegularElement' &&
			['script', 'style'].includes(node.name)
		)
			return
		if (node.type === 'ConstTag') {
			for (const declaration of node.declaration.declarations)
				if (declaration.init)
					bindMarkup(
						declaration.id,
						expressionRef(declaration.init, module, env),
						module,
						env,
					)
			return
		}
		if (node.type === 'Attribute') {
			if (copyAttribute(node.name))
				markup(node.value === true ? [] : node.value, env)
			return
		}
		if (node.type === 'SpreadAttribute') {
			const spread = expressionRef(node.expression, module, env)
			const resolved = unwrap(spread, modules)
			if (resolved?.node && ts.isObjectLiteralExpression(resolved.node))
				for (const property of resolved.node.properties) {
					if (
						ts.isPropertyAssignment(property) &&
						copyAttribute(keyName(property.name) ?? '')
					)
						inspect(ref(property.initializer, resolved.module, resolved.env))
				}
			return
		}
		if (node.type === 'EachBlock') {
			const nested = new Map(env)
			bindMarkup(
				node.context,
				expressionRef(node.expression, module, env),
				module,
				nested,
			)
			markup(node.body, nested)
			markup(node.fallback, env)
			return
		}
		if (node.type === 'RenderTag') {
			const call = node.expression
			const snippet = module.snippets.get(call.callee?.name)
			if (snippet) {
				const nested = new Map(env)
				snippet.parameters.forEach((parameter, index) => {
					if (parameter.type === 'Identifier' && call.arguments[index])
						nested.set(
							parameter.name,
							expressionRef(call.arguments[index], module, env),
						)
				})
				markup(snippet.body, nested)
			}
			return
		}
		if (node.type === 'RegularElement') {
			const attributes = node.attributes ?? []
			const attributeText = (name) => {
				const attribute = attributes.find(
					(item) => item.type === 'Attribute' && item.name === name,
				)
				return Array.isArray(attribute?.value) &&
					attribute.value[0]?.type === 'Text'
					? attribute.value[0].data
					: undefined
			}
			if (
				node.name === 'input' &&
				['button', 'reset', 'submit'].includes(attributeText('type'))
			) {
				const value = attributes.find(
					(item) => item.type === 'Attribute' && item.name === 'value',
				)
				if (value) markup(value.value, env)
			}
			if (
				node.name === 'meta' &&
				/^(?:description|(?:og:|twitter:)?(?:title|description))$/.test(
					attributeText('name') ?? attributeText('property') ?? '',
				)
			) {
				const content = attributes.find(
					(item) => item.type === 'Attribute' && item.name === 'content',
				)
				if (content) markup(content.value, env)
			}
		}
		for (const [key, child] of Object.entries(node))
			if (
				![
					'parent',
					'expression',
					'context',
					'index',
					'parameters',
					'test',
					'key',
					'name_loc',
					'loc',
					'metadata',
				].includes(key)
			)
				markup(child, node.type === 'Fragment' ? new Map(env) : env)
	}
	if (module.markup) markup(module.markup.fragment)
	if (module.styles)
		eachObject(module.styles, (node) => {
			if (
				node.type === 'Declaration' &&
				['content', '--tw-content'].includes(node.property)
			)
				for (const match of node.value
					.replace(
						/\burl\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)]*)\s*\)/gi,
						'',
					)
					.matchAll(/(['"])(.*?)\1/g))
					add(match[2], node.start + (module.cssOffset ?? 0))
		})
	eachTs(module.ast, (node) => {
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			node.expression.name.text === 'setAttribute' &&
			node.arguments.length >= 2 &&
			ts.isStringLiteralLike(node.arguments[0]) &&
			copyAttribute(node.arguments[0].text)
		)
			inspect(ref(node.arguments[1], module))
		if (ts.isPropertyAssignment(node) && copyName(keyName(node.name) ?? ''))
			inspect(ref(node.initializer, module))
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
			((ts.isPropertyAccessExpression(node.left) &&
				copyName(node.left.name.text)) ||
				(ts.isElementAccessExpression(node.left) &&
					copyName(keyName(node.left.argumentExpression) ?? '')))
		)
			inspect(ref(node.right, module))
		if (
			ts.isNewExpression(node) &&
			ts.isIdentifier(node.expression) &&
			['ApiError', 'UserFacingError'].includes(node.expression.text) &&
			node.arguments?.[0]
		)
			inspect(ref(node.arguments[0], module))
	})
	return findings
}

export function checkSources(sources, policy = { exceptions: [] }) {
	if (
		!policy ||
		typeof policy !== 'object' ||
		Array.isArray(policy) ||
		!Array.isArray(policy.exceptions)
	)
		throw new Error(
			'Localization policy must be an object with an exceptions array.',
		)
	const modules = new Map()
	const findings = []
	for (const [file, source] of sources) {
		if (!relevant(file)) continue
		try {
			modules.set(file, makeModule(file, source))
		} catch (error) {
			findings.push({
				file,
				line: 1,
				rule: 'parse-error',
				value: error.message,
			})
		}
	}
	for (const module of modules.values()) {
		try {
			findings.push(...findingsFor(module, modules))
		} catch (error) {
			findings.push({
				file: module.file,
				line: 1,
				rule: 'analysis-error',
				value: error.message,
			})
		}
	}
	const unique = [
		...new Map(findings.map((item) => [JSON.stringify(item), item])).values(),
	]
	const exceptions = policy.exceptions ?? []
	for (const exception of exceptions) {
		if (
			typeof exception.file !== 'string' ||
			exception.rule !== 'inline-text' ||
			typeof exception.value !== 'string' ||
			typeof exception.reason !== 'string' ||
			exception.reason.trim().length < 20
		)
			throw new Error(
				'Localization exceptions require exact file, inline-text rule, value and a reason of at least 20 characters.',
			)
		const matches = unique.filter(
			(item) =>
				item.file === exception.file &&
				item.rule === exception.rule &&
				item.value === exception.value,
		)
		if (!matches.length)
			throw new Error(
				'Unused localization exception: ' +
					exception.file +
					': ' +
					exception.value,
			)
		if (matches.length !== 1)
			throw new Error(
				'Localization exception must match exactly one occurrence: ' +
					exception.file +
					': ' +
					exception.value,
			)
	}
	if (
		new Set(
			exceptions.map((item) =>
				JSON.stringify([item.file, item.rule, item.value]),
			),
		).size !== exceptions.length
	)
		throw new Error('Duplicate localization exception.')
	return unique.filter(
		(item) =>
			!exceptions.some(
				(exception) =>
					item.file === exception.file &&
					item.rule === exception.rule &&
					item.value === exception.value,
			),
	)
}

export function checkSource(file, source, policy) {
	return checkSources(new Map([[file, source]]), policy)
}

export function scan({ cwd = process.cwd(), staged = false } = {}) {
	const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' })
	const files = git('ls-files', '-z').split('\0').filter(Boolean)
	if (!staged)
		files.push(
			...git('ls-files', '--others', '--exclude-standard', '-z')
				.split('\0')
				.filter(Boolean),
		)
	const read = (file) =>
		staged
			? git('show', ':' + file)
			: fs.readFileSync(path.join(cwd, file), 'utf8')
	const sources = new Map(
		[...new Set(files)]
			.filter(relevant)
			.filter((file) => staged || fs.existsSync(path.join(cwd, file)))
			.map((file) => [file, read(file)]),
	)
	const policyPath = 'localization-policy.json'
	const policy = files.includes(policyPath)
		? JSON.parse(read(policyPath))
		: { exceptions: [] }
	return checkSources(sources, policy)
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		const args = process.argv.slice(2)
		if (args.some((arg) => arg !== '--staged'))
			throw new Error('Usage: localization-check.mjs [--staged]')
		const findings = scan({ staged: args.includes('--staged') })
		for (const item of findings)
			console.error(
				`${item.file}:${item.line} [${item.rule}] ${JSON.stringify(item.value)}`,
			)
		console.log(`Localization: ${findings.length} violation(s)`)
		if (findings.length) process.exitCode = 1
	} catch (error) {
		console.error('Localization check failed: ' + error.message)
		process.exitCode = 2
	}
}
