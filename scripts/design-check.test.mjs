import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSource } from './design-check.mjs'

const file = 'packages/web/src/lib/components/example.svelte'
const rules = (source) => checkSource(file, source).map((f) => f.rule)

test('checks static and conditional utility classes without treating text as styling', () => {
	assert.deepEqual(rules('<p>Read #123 in the guide</p>'), [])
	assert.ok(rules('<div class="bg-[#abcdef]" />').includes('arbitrary-utility'))
	assert.ok(
		rules('<div class={active ? "bg-red-500" : "bg-reader"} />').includes(
			'nonsemantic-color',
		),
	)
	assert.ok(
		rules('<div class:bg-red-500={active} />').includes('nonsemantic-color'),
	)
	assert.ok(
		rules(
			'<div class={`w-[321px] ${active ? "text-ink" : "text-muted"}`} />',
		).includes('arbitrary-utility'),
	)
	assert.deepEqual(rules('<div class="bg-reader text-ink p-4" />'), [])
})

test('rejects raw CSS colors and inline geometry while accepting semantic tokens', () => {
	assert.ok(rules('<style>p { color: red }</style>').includes('literal-color'))
	assert.ok(
		rules('<div style="color: #fff; padding: 13px" />').includes(
			'literal-style',
		),
	)
	assert.ok(rules('<div style:color={"red"} />').includes('literal-color'))
	assert.ok(rules('<div style={"color: #fff"} />').includes('literal-color'))
	assert.deepEqual(rules('<style>p { color: var(--color-ink) }</style>'), [])
})

test('rejects copied primitives and tooltip content outside its owner', () => {
	assert.ok(
		rules(
			'<button class="inline-flex rounded-full bg-ink text-canvas px-5 py-2.5">Save</button>',
		).includes('duplicate-primitive'),
	)
	assert.ok(
		rules('<Tooltip.Content>Label</Tooltip.Content>').includes(
			'duplicate-primitive',
		),
	)
	assert.deepEqual(rules('<TooltipContent>Label</TooltipContent>'), [])
})

test('exceptions require an exact file, value and a reason', () => {
	const source = '<div class="w-[321px]" />'
	const exception = {
		file,
		rule: 'arbitrary-utility',
		value: 'w-[321px]',
		reason: 'Intentional fixed embed geometry approved in the design review.',
	}
	assert.deepEqual(checkSource(file, source, { exceptions: [exception] }), [])
	assert.equal(
		checkSource(file, source, { exceptions: [{ ...exception, reason: '' }] })
			.length,
		1,
	)
	assert.equal(
		checkSource(file, source, {
			exceptions: [{ ...exception, file: 'other.svelte' }],
		}).length,
		1,
	)
	assert.equal(
		checkSource(file, '<div class="w-[322px]" />', { exceptions: [exception] })
			.length,
		1,
	)
})

test('checks utility strings in shared TypeScript modules', () => {
	assert.ok(
		checkSource(
			'packages/web/src/lib/reader/new.ts',
			"export const bad = 'bg-blue-500'",
		).some((f) => f.rule === 'nonsemantic-color'),
	)
})

test('new palette tokens require matching DESIGN.md documentation', () => {
	assert.ok(
		checkSource(
			'packages/web/src/routes/layout.css',
			'@theme { --color-undocumented: #abcdef; }',
		).some((f) => f.rule === 'undocumented-color-token'),
	)
})

test('malformed Svelte fails closed', () => {
	assert.throws(() => rules('<div class="x">'))
})

test('named colors in CSS shorthands and literal bindings cannot bypass the palette', () => {
	for (const source of [
		'<div style="background: red; border: 1px solid red" />',
		'<div style:background={"rebeccapurple"} />',
		'<svg><path fill="red" /></svg>',
		'<div style="background: var(--local, red)" />',
		'<div style="color: var(--local, red)" />',
		'<div style="background-image: linear-gradient(red, blue)" />',
		'<div style="border-inline-start-color: red" />',
		'<div style={"border-bottom: 2px dashed papayawhip"} />',
		'<style>p { background: papayawhip; outline: 1px solid navy }</style>',
	])
		assert.ok(rules(source).includes('literal-color'), source)
	assert.deepEqual(
		rules(
			'<style>p { background: var(--color-reader); border: 1px solid var(--color-line) }</style>',
		),
		[],
	)
})

test('rejects native title tooltips except where title is the accessible name', () => {
	assert.ok(rules('<button title="Save">x</button>').includes('native-tooltip'))
	assert.ok(rules('<span title={label}>x</span>').includes('native-tooltip'))
	assert.ok(rules('<svg><title>Close</title></svg>').includes('native-tooltip'))
	assert.ok(
		rules('<Tooltip.Trigger title="Save">x</Tooltip.Trigger>').includes(
			'native-tooltip',
		),
	)
	assert.deepEqual(rules('<iframe title="Video" src="/x"></iframe>'), [])
	assert.deepEqual(rules('<abbr title="Really Simple">RSS</abbr>'), [])
	assert.deepEqual(rules('<Panel title="Settings" />'), [])
	assert.deepEqual(rules('<svelte:head><title>Page</title></svelte:head>'), [])
	assert.deepEqual(rules('<button aria-label="Save">x</button>'), [])
})

test('native tooltips are caught on dynamic elements and literal spreads', () => {
	const native = (source) => rules(source).includes('native-tooltip')
	assert.ok(native('<svelte:element this={tag} title="x" />'))
	assert.ok(native('<svelte:element this="div" title="x" />'))
	assert.ok(native('<div {...{ title: "x" }}></div>'))
	assert.ok(native('<div {...{ "title": label }}></div>'))
	assert.ok(native('<svelte:element this={tag} {...{ title: "x" }} />'))
	assert.ok(native('<Tooltip.Trigger {...{ title: "x" }} />'))
	assert.ok(!native('<svelte:element this={tag} class="p-4" />'))
	assert.ok(!native('<div {...{ id: "x" }}></div>'))
	assert.ok(!native('<div {...props}></div>'))
	assert.ok(!native('<svelte:element this="iframe" title="Player" />'))
	assert.ok(!native('<iframe {...{ title: "Player" }}></iframe>'))
})
