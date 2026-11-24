import colorNames from 'color-name'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const requireWeb = createRequire(
	new URL('../packages/web/package.json', import.meta.url),
)
const { parse } = requireWeb('svelte/compiler')
const ts = requireWeb('typescript')
const root = fileURLToPath(new URL('../', import.meta.url))
const stylesOwner = 'packages/web/src/lib/reader/styles.ts'
const namedColor = (value) =>
	value
		.replace(/url\([^)]*\)/gi, '')
		.replace(/var\(\s*--[\w-]+\s*/g, 'var(')
		.match(/[a-z]+/gi)
		?.some((word) => Object.hasOwn(colorNames, word.toLowerCase())) ?? false
const hasColor = (value) =>
	/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/i.test(
		value,
	)
// `title` is the browser's own tooltip: unstyled, mouse-only and not keyboard
// reachable. Interactive and text elements use `Tip`. These elements need a
// `title` as their accessible name (iframe) or expansion (abbr/dfn), not a tooltip.
const nativeTitleAllowed = new Set(['iframe', 'abbr', 'dfn'])
const design = fs
	.readFileSync(path.join(root, 'DESIGN.md'), 'utf8')
	.split('---')[1]

function walk(node, visit) {
	if (!node || typeof node !== 'object') return
	if (Array.isArray(node)) {
		node.forEach((n) => walk(n, visit))
		return
	}
	visit(node)
	for (const [key, value] of Object.entries(node))
		if (key !== 'parent') walk(value, visit)
}

export function checkSource(file, source, policy = { exceptions: [] }) {
	const findings = []
	const add = (rule, value, offset = 0) => {
		const exception = policy.exceptions?.find(
			(e) => e.file === file && e.rule === rule && e.value === value,
		)
		if (
			exception &&
			typeof exception.reason === 'string' &&
			exception.reason.trim().length >= 20
		)
			return
		if (!findings.some((f) => f.rule === rule && f.value === value))
			findings.push({
				file,
				rule,
				value,
				line: source.slice(0, offset).split('\n').length,
			})
	}
	const inspectString = (value, offset = 0) => {
		const tokens = value.split(/\s+/)
		for (const token of tokens) {
			if (/(?:^|:)[\w-]+-\[/.test(token))
				add('arbitrary-utility', token, offset)
			if (
				/(?:^|:)(?:bg|text|border|ring|outline|fill|stroke|decoration|placeholder|shadow|from|via|to)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)(?:\/[^\s]+)?$/.test(
					token,
				)
			)
				add('nonsemantic-color', token, offset)
		}
		if (file !== stylesOwner) {
			for (const [name, signature] of [
				[
					'primary-button',
					[
						'inline-flex',
						'rounded-full',
						'bg-ink',
						'text-canvas',
						'px-5',
						'py-2.5',
					],
				],
				[
					'field',
					['min-h-12', 'rounded-2xl', 'bg-reader', 'px-4', 'py-3', 'text-base'],
				],
				[
					'button-icon',
					[
						'grid',
						'size-7',
						'place-items-center',
						'rounded-full',
						'bg-canvas/10',
					],
				],
			])
				if (
					signature.every((t) => tokens.includes(t)) &&
					!(name === 'button-icon' && file.endsWith('/button-icon.svelte'))
				)
					add('duplicate-primitive', name + ': ' + value, offset)
		}
	}
	const inspectCss = (name, value, offset) => {
		if (
			name.startsWith('--color-') &&
			file === 'packages/web/src/routes/layout.css'
		) {
			const role = name.slice(8)
			const documented = design
				.split('\n')
				.some(
					(line) =>
						new RegExp('^  (?:dark-)?' + role + ':').test(line) &&
						line.includes(value),
				)
			if (!documented)
				add('undocumented-color-token', name + ': ' + value, offset)
			return
		}
		const colorProperty =
			name === 'color' ||
			name.endsWith('-color') ||
			['fill', 'stroke'].includes(name)
		if (
			hasColor(value) ||
			((colorProperty ||
				/^(?:background(?:-[a-z-]+)?|border(?:-[a-z-]+)?|outline|text-decoration|column-rule|box-shadow|text-shadow)$/.test(
					name,
				)) &&
				namedColor(value)) ||
			(colorProperty &&
				!value.includes('var(') &&
				!/^(?:none|transparent|currentColor|inherit|initial|unset)$/.test(
					value,
				))
		)
			add('literal-color', name + ': ' + value, offset)
		if (
			/^(?:padding|margin|gap|border-radius|font-size|box-shadow|transition-duration|transition-timing-function)(?:-|$)/.test(
				name,
			) &&
			!value.includes('var(')
		)
			add('literal-style', name + ': ' + value, offset)
	}
	if (file.endsWith('.svelte') || file.endsWith('.html')) {
		const ast = parse(source, { modern: true })
		walk(ast, (node) => {
			if (node.type === 'ClassDirective') inspectString(node.name, node.start)
			if (node.type === 'Literal' && typeof node.value === 'string')
				inspectString(node.value, node.start)
			if (node.type === 'TemplateElement')
				inspectString(node.value.raw, node.start)
			if (node.type === 'Attribute') {
				const values =
					node.value === true
						? []
						: Array.isArray(node.value)
							? node.value
							: node.value
								? [node.value]
								: []
				for (const part of values) {
					const text =
						part.type === 'Text'
							? part.data
							: part.type === 'ExpressionTag' &&
								  part.expression.type === 'Literal' &&
								  typeof part.expression.value === 'string'
								? part.expression.value
								: null
					if (text === null) continue
					if (node.name === 'class') inspectString(text, part.start)
					if (node.name === 'style')
						for (const decl of text.split(';')) {
							const i = decl.indexOf(':')
							if (i > 0)
								inspectCss(
									decl.slice(0, i).trim(),
									decl.slice(i + 1).trim(),
									part.start,
								)
						}
					if (
						['fill', 'stroke', 'color', 'bgcolor'].includes(node.name) &&
						(hasColor(text) || namedColor(text))
					)
						add('literal-color', node.name + ': ' + text, part.start)
				}
			}
			if (node.type === 'StyleDirective' && node.value)
				for (const part of Array.isArray(node.value)
					? node.value
					: [node.value]) {
					if (part.type === 'Text') inspectCss(node.name, part.data, part.start)
					if (
						part.type === 'ExpressionTag' &&
						part.expression.type === 'Literal' &&
						typeof part.expression.value === 'string'
					)
						inspectCss(node.name, part.expression.value, part.start)
				}
			if (
				node.type === 'Component' &&
				node.name === 'Tooltip.Content' &&
				!file.endsWith('/tooltip-content.svelte')
			)
				add('duplicate-primitive', 'Tooltip.Content', node.start)
			const dynamicTag =
				node.type === 'SvelteElement' &&
				!(
					node.tag?.type === 'Literal' &&
					nativeTitleAllowed.has(String(node.tag.value))
				)
			if (
				(node.type === 'RegularElement' ||
					dynamicTag ||
					(node.type === 'Component' && node.name.includes('.'))) &&
				!nativeTitleAllowed.has(node.name)
			) {
				const label =
					node.type === 'SvelteElement' ? 'svelte:element' : node.name
				const title = node.attributes?.find(
					(a) => a.type === 'Attribute' && a.name === 'title',
				)
				if (title) add('native-tooltip', '<' + label + ' title>', title.start)
				// {...{ title: 'x' }}: a literal object spread carries a native tooltip too.
				for (const spread of node.attributes ?? []) {
					if (
						spread.type !== 'SpreadAttribute' ||
						spread.expression?.type !== 'ObjectExpression'
					)
						continue
					const key = spread.expression.properties.find(
						(p) =>
							p.type === 'Property' &&
							!p.computed &&
							(p.key.name === 'title' || p.key.value === 'title'),
					)
					if (key)
						add(
							'native-tooltip',
							'<' + label + ' {...{ title }}>',
							spread.start,
						)
				}
				if (node.name === 'title')
					add('native-tooltip', '<title> inside markup', node.start)
			}
			if (node.type === 'Declaration')
				inspectCss(node.property, node.value, node.start)
		})
	} else if (file.endsWith('.css')) {
		const ast = parse('<style>' + source + '</style>', { modern: true })
		walk(ast.css, (node) => {
			if (node.type === 'Declaration')
				inspectCss(node.property, node.value, Math.max(0, node.start - 7))
		})
	} else if (file.endsWith('.ts')) {
		const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
		const visit = (node) => {
			if (
				ts.isStringLiteralLike(node) ||
				ts.isTemplateHead(node) ||
				ts.isTemplateMiddle(node) ||
				ts.isTemplateTail(node)
			)
				inspectString(node.text, node.getStart(ast))
			ts.forEachChild(node, visit)
		}
		visit(ast)
	}
	return findings
}

export function scan(policy) {
	const results = []
	const visit = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name)
			if (entry.isDirectory()) visit(full)
			else if (
				/\.(?:svelte|html|css|ts)$/.test(entry.name) &&
				!entry.name.endsWith('.test.ts')
			)
				results.push(
					...checkSource(
						path.relative(root, full).split(path.sep).join('/'),
						fs.readFileSync(full, 'utf8'),
						policy,
					),
				)
		}
	}
	visit(path.join(root, 'packages/web/src'))
	return results
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const policy = JSON.parse(
		fs.readFileSync(path.join(root, 'design-policy.json'), 'utf8'),
	)
	for (const exception of policy.exceptions)
		if (
			!exception.reason ||
			exception.reason.trim().length < 20 ||
			!exception.file.startsWith('packages/web/src/')
		)
			throw Error(
				'Each design exception needs a scoped file and reviewable reason',
			)
	const findings = scan(policy)
	for (const f of findings)
		console.error(`${f.file}:${f.line} [${f.rule}] ${f.value}`)
	console.log(`Design policy: ${findings.length} violation(s)`)
	process.exitCode = Number(findings.length > 0)
}
