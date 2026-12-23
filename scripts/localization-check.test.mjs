import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { checkSource, checkSources } from './localization-check.mjs'

const file = 'packages/web/src/Example.svelte'
/** Text traced to a reader, without the broader `unlisted-text` rule. */
const traced = (findings) =>
	findings.filter((item) => item.rule === 'inline-text')
const rejected = [
	['plain text', '<p>Hello</p>'],
	['lowercase single word', '<button>save</button>'],
	['Unicode and entities', '<p>Živjo &amp; čao</p>'],
	[
		'nested blocks',
		'{#if visible}{#each values as value}<span>Retry</span>{/each}{/if}',
	],
	['title', '<svelte:head><title>Subscriptions</title></svelte:head>'],
	['aria label', '<button aria-label="save" />'],
	['aria description', '<button aria-description="save" />'],
	['aria role description', '<div aria-roledescription="carousel" />'],
	['aria value text', '<div aria-valuetext="half" />'],
	['placeholder', '<input placeholder="Search" />'],
	['alt', '<img src="/art.svg" alt="Library" />'],
	['component description', '<EmptyState description="Nothing here" />'],
	['component caption', '<Widget caption="hello" />'],
	['component helper text', '<Widget helperText="hello" />'],
	['component expression', '<Widget label={busy ? "Waiting" : label} />'],
	['inline expression', '<p>{"hello"}</p>'],
	['conditional fallback', '<p>{title ?? "Untitled"}</p>'],
	['conditional branches', '<p>{read ? "Read" : "Unread"}</p>'],
	['logical expression', '<p>{ready && "Ready"}</p>'],
	['template', '<p>{`Open ${title}`}</p>'],
	['concatenation', '<p>{"Open " + title}</p>'],
	['local alias', '<script>const label = "Read"</script><p>{label}</p>'],
	['alias chain', '<script>const a = "Read"; const b = a</script><p>{b}</p>'],
	['local assignment', '<script>let x = ""; x = "hello"</script><p>{x}</p>'],
	[
		'callback assignment',
		'<script>let x; function update(){ x = "hello" }</script><p>{x}</p>',
	],
	[
		'local function',
		'<script>function greeting(){ return "hello" }</script><p>{greeting()}</p>',
	],
	[
		'function branches',
		'<script>function greeting(){ if (ready) return "hello"; return m.other }</script><p>{greeting()}</p>',
	],
	[
		'function argument',
		'<script>function identity(value){ return value }</script><p>{identity("hello")}</p>',
	],
	[
		'function default',
		'<script>function greeting(value = "hello"){ return value }</script><p>{greeting()}</p>',
	],
	[
		'arrow helper',
		'<script>const greeting = () => "hello"</script><p>{greeting()}</p>',
	],
	[
		'destructured alias',
		'<script>const {code: displayed} = {code: \"hello\"}</script><p>{displayed}</p>',
	],
	[
		'destructured each',
		'<script>const entries=[{code:\"hello\"}]</script>{#each entries as {code}}<p>{code}</p>{/each}',
	],
	[
		'catalog argument',
		'<script>import {messages as m} from \"#lib/i18n/en.ts\"</script><p>{m.openPost(\"hello\")}</p>',
	],
	[
		'object property',
		'<script>const item = { caption: "hello" }</script><p>{item.caption}</p>',
	],
	[
		'arbitrary object property',
		'<script>const item = { thing: "hello" }</script><p>{item.thing}</p>',
	],
	[
		'object spread',
		'<script>const other = {thing: "hello"}; const item = {...other}</script><p>{item.thing}</p>',
	],
	[
		'array each property',
		'<script>const items = [{thing: "hello"}]</script>{#each items as item}<p>{item.thing}</p>{/each}',
	],
	[
		'array find property',
		'<script>const items = [{thing: "hello"}]</script><p>{items.find(x => true)?.thing}</p>',
	],
	[
		'array map property',
		'<script>const items = [{thing: "hello"}]</script><p>{items.map(x => x.thing)}</p>',
	],
	['markup const', '{@const label = "hello"}<p>{label}</p>'],
	[
		'snippet',
		'{#snippet label(value)}<p>{value}</p>{/snippet}{@render label("hello")}',
	],
	[
		'state wrapper',
		'<script>let label = $state("hello")</script><p>{label}</p>',
	],
	[
		'derived wrapper',
		'<script>let label = $derived("hello")</script><p>{label}</p>',
	],
	[
		'derived by',
		'<script>let documentTitle = $derived.by(() => { if (account) return "Subscriptions"; return m.home })</script><svelte:head><title>{documentTitle}</title></svelte:head>',
	],
	[
		'inline closure',
		'<p>{(() => { const notice = \"Inline closure\"; return notice })()}</p>',
	],
	['string transform', '<p>{"save".toUpperCase()}</p>'],
	['string concat', '<p>{title.concat(" text")}</p>'],
	['string replacement', '<p>{title.replace("old", "new")}</p>'],
	['string join', '<p>{items.join(" and ")}</p>'],
	['inline spread props', '<Widget {...{label: "hello"}} />'],
	[
		'local spread props',
		'<script>const props = {label: "hello"}</script><Widget {...props} />',
	],
	['submit value', '<input type="submit" value="Save" />'],
	['button value', '<input type="button" value={"Save"} />'],
	[
		'meta description',
		'<svelte:head><meta name="description" content="Reader app" /></svelte:head>',
	],
	[
		'open graph title',
		'<svelte:head><meta property="og:title" content="Reader app" /></svelte:head>',
	],
	['CSS generated copy', '<style>.label::after {content: "New";}</style>'],
]
for (const [name, source] of rejected)
	test(`rejects ${name}`, () => {
		const findings = checkSource(file, source)
		assert.ok(
			findings.some((item) => item.rule === 'inline-text'),
			JSON.stringify(findings),
		)
		assert.ok(
			!findings.some((item) => item.rule.endsWith('error')),
			JSON.stringify(findings),
		)
	})

const accepted = [
	[
		'catalog',
		'<script>import {messages as m} from "#lib/i18n/en.ts"</script><button aria-label={m.save}>{m.save}</button>',
	],
	['technical enums', '<p>{kind === "posts" ? m.posts : m.video}</p>'],
	[
		'enum state',
		'<script>let kind = $state("all")</script><p>{kind === "all" ? m.all : m.other}</p>',
	],
	[
		'technical attributes',
		'<input type="text" value="technical" id="input" name="query" autocomplete="email" data-kind="posts" />',
	],
	[
		'CSS alias name',
		'<script>const navLabel="text-xs leading-none"</script><span class={navLabel}>{m.more}</span>',
	],
	[
		'non-copy attributes',
		'<a href="https://example.com" target="_blank" rel="noopener">{title}</a>',
	],
	[
		'icon and role metadata',
		'<Icon weight="regular" /><span role="status" aria-live="polite" aria-hidden="true" />',
	],
	['empty and punctuation', '<p> · {""}{42}{":"}{count}</p>'],
	[
		'external source content',
		'<p>{post.title}</p><img alt={post.title} src={post.image} />',
	],
	[
		'external helper',
		'<script>import {format} from "external"</script><p>{format(post.date)}</p>',
	],
	[
		'local technical helper',
		'<script>function kind(){return "posts"}</script><p>{kind() === "posts" ? m.posts : m.video}</p>',
	],
	['regular expression', '<p>{(/posts/).test(title) ? m.posts : m.other}</p>'],
	[
		'string replacement search pattern',
		'<p>{title.replace("posts", m.posts)}</p>',
	],
	['comments', '<!-- Hello --><p>{m.text}</p>'],
	[
		'CSS content image',
		'<style>.x::before {content: url(\"/icons/read.svg\");}</style>',
	],
	[
		'CSS image and empty generated content',
		'<style>.label::after {content: ""; background: url("/hello.svg");}</style>',
	],
	[
		'language and engine placeholders',
		'<!doctype html><html lang="en"><head>%sveltekit.head%</head><body>%sveltekit.body%</body></html>',
	],
	[
		'HTML technical bootstrap',
		'<html><head><script>const theme = "dark"; document.documentElement.classList.add(theme)</script></head></html>',
	],
]
for (const [name, source] of accepted)
	test(`accepts ${name}`, () => assert.deepEqual(checkSource(file, source), []))

test('resolves relative and #lib imported helper returns, aliases and defaults', () => {
	const sources = new Map([
		[
			'packages/web/src/lib/text.ts',
			'export function formatWhen(value = "Never"){ return value }',
		],
		['packages/web/src/lib/other.ts', 'export const label = "Other"'],
		[
			'packages/web/src/routes/+page.svelte',
			'<script>import {formatWhen as when} from "#lib/text.ts"; import {label} from "../lib/other.ts"</script><p>{when()} {label}</p>',
		],
	])
	assert.deepEqual(
		checkSources(sources)
			.map((item) => item.value)
			.sort(),
		['Never', 'Other'],
	)
})

test('instance values shadow module values without changing module helper lexical scope', () => {
	const accepted =
		'<script module>const notice="Technical module value";</script><script>const notice=externalValue;</script><p>{notice}</p>'
	assert.deepEqual(traced(checkSource(file, accepted)), [])
	const helper =
		'<script module>const notice="Module copy"; function moduleHelper(){return notice}</script><script>const notice=externalValue;</script><p>{moduleHelper()}</p>'
	assert.deepEqual(
		traced(checkSource(file, helper)).map((x) => x.value),
		['Module copy'],
	)
})

test('module and instance imports have separate lexical bindings', () => {
	const helper = 'packages/web/src/lib/module-label.ts'
	const instance = 'packages/web/src/lib/instance-label.ts'
	const sources = new Map([
		[helper, 'export const label="Module copy"'],
		[instance, 'export const label="Instance copy"'],
		[
			file,
			'<script module>import {label} from "#lib/module-label.ts";function moduleHelper(){return label}</script><script>import {label} from "#lib/instance-label.ts"</script><p>{label} {moduleHelper()}</p>',
		],
	])
	assert.deepEqual(
		checkSources(sources)
			.map((x) => x.value)
			.sort(),
		['Instance copy', 'Module copy'],
	)
	sources.set(
		file,
		'<script module>import {label} from "#lib/module-label.ts"</script><script>const label=externalValue</script><p>{label}</p>',
	)
	assert.deepEqual(traced(checkSources(sources)), [])
})

test('resolves renamed exports', () => {
	const result = checkSources(
		new Map([
			[
				'packages/web/src/lib/helper.ts',
				'const notice=\"hello\"; export {notice as caption}',
			],
			[
				file,
				'<script>import {caption} from \"#lib/helper.ts\"</script><p>{caption}</p>',
			],
		]),
	)
	assert.deepEqual(
		result.map((x) => x.value),
		['hello'],
	)
})

test('resolves namespace imported helper and ignores catalog implementation literals', () => {
	const sources = new Map([
		[
			'packages/web/src/lib/text.ts',
			'export function formatWhen(){ return "Never" }',
		],
		[
			'packages/web/src/lib/i18n/en.ts',
			'export const messages = {save:"Save"}',
		],
		[
			'packages/web/src/routes/+page.svelte',
			'<script>import * as text from "#lib/text.ts"; import {messages as m} from "#lib/i18n/en.ts"</script><p>{text.formatWhen()} {m.save}</p>',
		],
	])
	assert.deepEqual(
		checkSources(sources).map((item) => item.value),
		['Never'],
	)
})

test('reports the original declaration line and column, not synthetic sink offsets', () => {
	const source =
		'<script>\n const label = "Hello"\n</script>\n<div>\n<span>{label}</span>\n</div>'
	const [finding] = checkSource(file, source)
	assert.equal(finding.line, 2)
	assert.equal(finding.column, 16)
})

test('keeps shadowed function parameter separate from top-level copy aliases', () => {
	const source =
		'<script>const value="Hello"; function identity(value){return value}</script><p>{identity(m.save)}</p>'
	assert.deepEqual(traced(checkSource(file, source)), [])
})

test('finds TS UI fields, DOM assignments and user-facing errors; ignores technical strings', () => {
	const findings = checkSource(
		'packages/web/src/lib/state.ts',
		'const action="preview"; const opts={label:"Save"}; el.textContent="Done"; state.message="Failed"; throw new ApiError("Unavailable",500)',
	)
	assert.deepEqual(findings.map((item) => item.value).sort(), [
		'Done',
		'Failed',
		'Save',
		'Unavailable',
	])
})

test('checks DOM copy attributes but accepts technical DOM attributes', () => {
	assert.equal(
		checkSource(
			'packages/web/src/example.ts',
			'el.setAttribute(\"aria-label\",\"Save\")',
		)[0].value,
		'Save',
	)
	assert.deepEqual(
		checkSource(
			'packages/web/src/example.ts',
			'el.setAttribute(\"class\",\"text-xs\")',
		),
		[],
	)
})

test('checks static bracket display assignments and permits technical fields', () => {
	const source = `state['message']='Save'; el['textContent']='Done'; state['action']='preview'`
	assert.deepEqual(
		checkSource('packages/web/src/state.ts', source)
			.map((x) => x.value)
			.sort(),
		['Done', 'Save'],
	)
})

test('fails closed for malformed TS and Svelte', () => {
	assert.equal(
		checkSource('packages/web/src/bad.ts', 'const = ;')[0].rule,
		'parse-error',
	)
	assert.equal(checkSource(file, '<div>{')[0].rule, 'parse-error')
})

test('excludes catalog, tests, declarations and server-only environment diagnostics', () => {
	for (const file of [
		'packages/web/src/lib/i18n/en.ts',
		'packages/web/src/lib/state.test.ts',
		'packages/web/src/types.d.ts',
		'packages/web/src/lib/server/db/index.ts',
		'packages/web/src/env.ts',
	])
		assert.deepEqual(checkSource(file, 'const message="Technical"'), [])
})

test('supports native HTML copy and CSS content', () => {
	assert.equal(
		checkSource(
			'packages/web/src/app.html',
			'<html lang="en"><body>Hello</body></html>',
		)[0].value,
		'Hello',
	)
	assert.equal(
		checkSource(
			'packages/web/src/routes/style.css',
			'.x::after{content:"Hello"}',
		)[0].value,
		'Hello',
	)
})

test('rejects malformed policy structure and checks noncatalog components in i18n', () => {
	for (const policy of [null, [], {}, { exceptions: 'bad' }])
		assert.throws(() => checkSource(file, '<p>{m.hello}</p>', policy), /policy/)
	assert.equal(
		checkSource('packages/web/src/lib/i18n/Dialog.svelte', '<p>Hello</p>')[0]
			.value,
		'Hello',
	)
})

test('exceptions are exact, reasoned, unique and cannot hide newly duplicated copy', () => {
	const exception = {
		file,
		rule: 'inline-text',
		value: 'Brand',
		reason: 'A fixed external product trademark.',
	}
	assert.deepEqual(
		checkSource(file, '<p>Brand</p>', { exceptions: [exception] }),
		[],
	)
	assert.throws(
		() => checkSource(file, '<p>Other</p>', { exceptions: [exception] }),
		/Unused/,
	)
	assert.throws(
		() =>
			checkSource(file, '<p>Brand</p><p>Brand</p>', {
				exceptions: [exception],
			}),
		/exactly one/,
	)
	assert.throws(
		() =>
			checkSource(file, '<p>Brand</p>', {
				exceptions: [{ ...exception, reason: 'short' }],
			}),
		/reason/,
	)
	assert.throws(
		() =>
			checkSource(file, '<p>Brand</p>', { exceptions: [exception, exception] }),
		/Duplicate/,
	)
})

const checker = path.resolve('scripts/localization-check.mjs')
function repository(run) {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'localization checker '))
	const git = (...args) =>
		execFileSync('git', args, {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		}).trim()
	const write = (file, source) => {
		const target = path.join(cwd, file)
		fs.mkdirSync(path.dirname(target), { recursive: true })
		fs.writeFileSync(target, source)
	}
	const check = (...args) =>
		spawnSync(process.execPath, [checker, ...args], { cwd, encoding: 'utf8' })
	try {
		git('init', '-b', 'feature')
		git('config', 'user.name', 'Checker fixture')
		git('config', 'user.email', 'checker@local.test')
		git('config', 'core.hooksPath', '/dev/null')
		git('config', 'commit.gpgsign', 'false')
		run({ cwd, git, write, check })
	} finally {
		fs.rmSync(cwd, { recursive: true, force: true })
	}
}

test('CLI catches committed and untracked copy in a clean checkout', () =>
	repository(({ git, write, check }) => {
		write(file, '<p>Hello</p>')
		git('add', '.')
		git('commit', '-m', 'fixture')
		let result = check()
		assert.equal(result.status, 1, result.stdout + result.stderr)
		assert.match(result.stderr, /Hello/)
		write(file, '<p>{m.hello}</p>')
		assert.equal(check().status, 0)
		write('packages/web/src/new.svelte', '<p>New</p>')
		assert.equal(check().status, 1)
	}))

test('CLI --staged reads the complete index and cannot be masked by an unstaged fix or policy', () =>
	repository(({ git, write, check }) => {
		write(file, '<p>Hello</p>')
		git('add', '.')
		write(file, '<p>{m.hello}</p>')
		write(
			'localization-policy.json',
			JSON.stringify({
				exceptions: [
					{
						file,
						rule: 'inline-text',
						value: 'Hello',
						reason: 'Unstaged exceptions must not apply.',
					},
				],
			}),
		)
		const result = check('--staged')
		assert.equal(result.status, 1, result.stdout + result.stderr)
		assert.match(result.stderr, /Hello/)
		git('add', file)
		assert.equal(check('--staged').status, 0)
	}))

test('CLI --staged checks unchanged indexed source when only checker policy changes', () =>
	repository(({ git, write, check }) => {
		write(file, '<p>Hello</p>')
		git('add', '.')
		git('commit', '-m', 'existing violation')
		write('localization-policy.json', '{"exceptions":[]}')
		git('add', 'localization-policy.json')
		assert.equal(check('--staged').status, 1)
		git('rm', file)
		assert.equal(check('--staged').status, 0)
	}))

test('CLI reports scan failure and usage separately from copy violations', () =>
	repository(({ git, write, check }) => {
		write(file, '<p>{m.hello}</p>')
		write('localization-policy.json', '{')
		git('add', '.')
		assert.equal(check('--staged').status, 2)
		assert.equal(check('--unknown').status, 2)
	}))
