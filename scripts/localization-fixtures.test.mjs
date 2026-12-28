/* Ways text can reach a reader (or not), beyond the ones the app uses today. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSources, readsLikeCopy } from './localization-check.mjs'

const W = 'packages/web/src/lib/'
const A = 'packages/api/src/'
const f = 'packages/web/src/routes/+page.svelte'
/** One page, or several files by path. */
const c = (name, files) => [
	name,
	typeof files === 'string' ? { [f]: files } : files,
]
const check = (files) => checkSources(new Map(Object.entries(files)))

const rejected = [
	c('title of a social Post without words', {
		[A + 'infrastructure/a.ts']:
			'const name=(photo:boolean)=>photo?"zq":"";export const post=(text:string)=>shortPostText(text||name(true))',
	}),
	c('unit after a value and a slash', {
		[A + 'infrastructure/mail/a.ts']:
			'export const mail=(price:string)=>({text:`${price}/zq`})',
	}),
	c('sentence that starts with a link', {
		[A + 'infrastructure/mail/a.ts']:
			'export const mail=(link:string)=>({text:`${link}/ zq`})',
	}),
	c('prop of local component', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C kind="zq"/>',
		[W + 'C.svelte']: '<script>let {kind}=$props()</script><p>{kind}</p>',
	}),
	c(
		'prop renamed+default',
		'<script>let {kind: k="zq"}=$props()</script><p>{k}</p>',
	),
	c('props object', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C kind="zq"/>',
		[W + 'C.svelte']:
			'<script>const props=$props()</script><p>{props.kind}</p>',
	}),
	c('two-level prop', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C a={"zq"}/>',
		[W + 'C.svelte']:
			'<script>import D from "./D.svelte"; let {a}=$props()</script><D b={a}/>',
		[W + 'D.svelte']: '<script>let {b}=$props()</script>{b}',
	}),
	c('rest props', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C b="zq"/>',
		[W + 'C.svelte']:
			'<script>import D from "./D.svelte"; let {...rest}=$props()</script><D {...rest}/>',
		[W + 'D.svelte']: '<script>let {b}=$props()</script>{b}',
	}),
	c(
		'dynamic lookup',
		'<script>const t={a:"zq",b:"x"}; let k=$state("a")</script><p>{t[k]}</p>',
	),
	c(
		'lookup of functions',
		'<script>const t={a:()=>"zq"}; let k="a"</script><p>{t[k]()}</p>',
	),
	c(
		'Map get',
		'<script>const t=new Map([["a","zq"]])</script><p>{t.get(k)}</p>',
	),
	c(
		'Map set',
		'<script>const t=new Map(); t.set("a","zq")</script><p>{t.get(k)}</p>',
	),
	c('Set', '<script>const t=new Set(["zq"])</script>{#each t as x}{x}{/each}'),
	c(
		'push',
		'<script>const t=[]; t.push("zq")</script>{#each t as x}{x}{/each}',
	),
	c(
		'Object.values',
		'<script>const t={a:"zq"}</script>{#each Object.values(t) as x}{x}{/each}',
	),
	c(
		'Object.entries',
		'<script>const t={a:"zq"}</script>{#each Object.entries(t) as [k,v]}{v}{/each}',
	),
	c(
		'Object.keys',
		'<script>const t={zq:1}</script>{#each Object.keys(t) as x}{x}{/each}',
	),
	c(
		'tuple',
		'<script>const t=[["a","zq"]]</script>{#each t as [k,v]}{v}{/each}',
	),
	c('store', {
		[W + 's.ts']:
			'import {writable} from "svelte/store"; export const s=writable({note:""}); export const f=()=>s.update(v=>({...v,note:"zq"}))',
		[f]: '<script>import {s} from "#lib/s.ts"</script>{$s.note}',
	}),
	c(
		'store set',
		'<script>import {writable} from "svelte/store"; const s=writable(""); s.set("zq")</script>{$s}',
	),
	c(
		'store update',
		'<script>import {writable} from "svelte/store"; const s=writable(""); s.update(()=>"zq")</script>{$s}',
	),
	c(
		'derived store',
		'<script>import {derived} from "svelte/store"; const s=derived(a,(v)=>v?"zq":"")</script>{$s}',
	),
	c(
		'derived store set',
		'<script>import {derived} from "svelte/store"; const s=derived(a,(v,set)=>{set("zq")})</script>{$s}',
	),
	c(
		'class field',
		'<script>class A{note=$state("zq")} const a=new A()</script>{a.note}',
	),
	c(
		'class getter',
		'<script>class A{get note(){return "zq"}} const a=new A()</script>{a.note}',
	),
	c(
		'class method',
		'<script>class A{note(){return "zq"}} const a=new A()</script>{a.note()}',
	),
	c(
		'constructor param',
		'<script>class A{constructor(n){this.note=n}} const a=new A("zq")</script>{a.note}',
	),
	c(
		'await block',
		'<script>const p=async()=>"zq"</script>{#await p() then x}{x}{/await}',
	),
	c(
		'promise then',
		'<script>let x=$state(""); load().then(()=>{x="zq"})</script>{x}',
	),
	c(
		'then value',
		'<script>const p=load().then(()=>"zq")</script>{#await p then x}{x}{/await}',
	),
	c('nullish assign', '<script>let x; x??="zq"</script>{x}'),
	c('plus assign', '<script>let x=""; x+="zq"</script>{x}'),
	c('comma', '<p>{(a,"zq")}</p>'),
	c(
		'switch',
		'<script>function g(k){switch(k){case 1:return "zq";default:return ""}}</script>{g(1)}',
	),
	c(
		'try catch',
		'<script>function g(){try{return a()}catch{return "zq"}}</script>{g()}',
	),
	c(
		'throw error message',
		'<script>let x=$state("");try{a()}catch(e){x=e.message} class E extends Error{} </script>{x}<!-- -->{"zq"}',
	),
	c('re-export', {
		[W + 'a.ts']: 'export const t="zq"',
		[W + 'index.ts']: 'export {t} from "./a.ts"',
		[f]: '<script>import {t} from "#lib"</script>{t}',
	}),
	c('export star', {
		[W + 'a.ts']: 'export const t="zq"',
		[W + 'b.ts']: 'export * from "./a.ts"',
		[f]: '<script>import {t} from "#lib/b.ts"</script>{t}',
	}),
	c('default export', {
		[W + 'a.ts']: 'export default "zq"',
		[f]: '<script>import t from "#lib/a.ts"</script>{t}',
	}),
	c('callback arg', {
		[W + 'a.ts']: 'export function run(show){show("zq")}',
		[f]: '<script>import {run} from "#lib/a.ts"; let x=$state(""); run((v)=>{x=v})</script>{x}',
	}),
	c('component callback', {
		[f]: '<script>import C from "#lib/C.svelte"; let x=$state("")</script><C onpick={(v)=>{x=v}}/>{x}',
		[W + 'C.svelte']:
			'<script>let {onpick}=$props()</script><button onclick={()=>onpick("zq")}></button>',
	}),
	c(
		'handler assign',
		'<script>let x=$state("")</script><button onclick={()=>{x="zq"}}></button>{x}',
	),
	c(
		'bind value',
		'<script>let x=$state("zq")</script><p bind:textContent={x}></p>',
	),
	c('snippet via prop', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C>{#snippet row(v)}{v}{/snippet}</C>',
		[W + 'C.svelte']: '<script>let {row}=$props()</script>{@render row("zq")}',
	}),
	c('svelte:element', '<svelte:element this={"p"} aria-label="zq"/>'),
	c(
		'svelte:boundary',
		'<svelte:boundary>{#snippet failed()}zq{/snippet}</svelte:boundary>',
	),
	c('svg text', '<svg><title>zq</title><text>zq</text></svg>'),
	c('html tag', '{@html "<b>zq</b>"}'),
	c('document.title', '<script>document.title="zq"</script>'),
	c('title attr expr', '<button title={busy?"zq":undefined}></button>'),
	c('tailwind content', '<p class="before:content-[\'zq\']"></p>'),
	c('css var content', '<style>p::after{content:"zq"}</style>'),
	c('noscript', {
		'packages/web/src/app.html':
			'<html><body><noscript>zq</noscript></body></html>',
	}),
	c('key block', '{#key a}zq{/key}'),
	c('each else', '{#each a as b}{b}{:else}zq{/each}'),
	c('await pending', '{#await p}zq{:then x}{x}{:catch e}zq{/await}'),
	c(
		'Array.from map',
		'<script>const t=Array.from({length:2},()=>"zq")</script>{#each t as x}{x}{/each}',
	),
	c('reduce', '<p>{a.reduce((s,x)=>s+"zq","")}</p>'),
	c(
		'generator',
		'<script>function* g(){yield "zq"}</script>{#each g() as x}{x}{/each}',
	),
	c('enum', {
		[W + 'a.ts']: 'export enum E{A="zq"}',
		[f]: '<script>import {E} from "#lib/a.ts"</script>{E.A}',
	}),
	c(
		'fromEntries',
		'<script>const t=Object.fromEntries([["a","zq"]])</script>{t[k]}',
	),
	c('flatMap', '<p>{a.flatMap(x=>["zq"]).join(" ")}</p>'),
	c('String.raw', '<p>{String.raw`zq`}</p>'),
	c('nested destructure', '<script>const {a:{b}}={a:{b:"zq"}}</script>{b}'),
	c('destructure default', '<script>const {b="zq"}=x</script>{b}'),
	c('destructured param', '<script>const g=({b})=>b</script>{g({b:"zq"})}'),
	c('rest args', '<script>const g=(...a)=>a.join(" ")</script>{g("zq")}'),
	c('spread arg', '<script>const g=(a)=>a; const l=["zq"]</script>{g(...l)}'),
	c('curried', '<script>const g=(a)=>(b)=>a</script>{g("zq")(1)}'),
	c('iife', '<p>{(()=>"zq")()}</p>'),
	c(
		'getContext',
		'<script>import {setContext,getContext} from "svelte"; setContext("k","zq"); const x=getContext("k")</script>{x}',
	),
	c('toast', {
		[W + 't.ts']:
			'export const toasts={push(message){list.update(l=>[...l,{message}])}}',
		[f]: '<script>import {toasts} from "#lib/t.ts"; toasts.push("zq")</script>',
	}),
	c('confirm', '<script>confirm("zq")</script>'),
	c('validity', '<script>el.setCustomValidity("zq")</script>'),
	c('module script', '<script module>export const t="zq"</script>{t}'),
	c('svelte.ts rune', {
		[W + 'a.svelte.ts']: 'class T{v=$state("zq")} export const t=new T()',
		[f]: '<script>import {t} from "#lib/a.svelte.ts"</script>{t.v}',
	}),
	c('unexplained sentence', {
		[W + 'a.ts']: 'external("Could not save your changes")',
	}),
	c('unexplained label', { [W + 'a.ts']: 'external("Save")' }),
	c('unexplained non-latin', { [W + 'a.ts']: 'external("сохранить")' }),
	c('option text', '<select><option>zq</option></select>'),
	c('optgroup label', '<select><optgroup label="zq"/></select>'),
	c(
		'data attr read by css',
		'<p data-label="zq"></p><style>p::after{content:attr(data-label)}</style>',
	),
	c('api message field', {
		[A + 'api/x.ts']:
			'export const a=(r)=>r.code(400).send({error:"x",message:"Bad thing"})',
	}),
	c('api error.message', {
		[A + 'api/x.ts']:
			'export const a=(r,error)=>r.send({error:"x",detail:error.message})',
	}),
	c('api String(error)', {
		[A + 'api/x.ts']: 'export const a=(r,error)=>r.send({error:String(error)})',
	}),
	c('push title and body', {
		[A + 'infrastructure/push/x.ts']:
			'const s="zq"; export const a={title:s,url:"x"}; export const b={body:"zq"}',
	}),
	c('api subject', {
		[A + 'infrastructure/mail/x.ts']:
			'const s="zq"; export const a={subject:s}',
	}),
	c('api markup', { [A + 'infrastructure/mail/x.ts']: 'markup`<p>zq</p>`' }),
	c('api markup value', {
		[A + 'infrastructure/mail/x.ts']: 'markup`<p>${"zq"}</p>`',
	}),
	c('api html string', {
		[A + 'api/x.ts']: 'export const a="<title>zq</title>"',
	}),
	c('api lower word send', {
		[A + 'api/x.ts']: 'export const a=(r)=>r.send({title:"Welcome"})',
	}),
]

for (const [name, files] of rejected)
	test(`rejects ${name}`, () => {
		const findings = check(files)
		assert.notEqual(findings.length, 0)
		assert.deepEqual(
			findings.filter((item) => /parse|analysis/.test(item.rule)),
			[],
		)
	})

const accepted = [
	c('key a request sends, beside text guessed from response headers', {
		[A + 'infrastructure/mail/a.ts']:
			'export const mail=(r:Response)=>({text:r.headers.get("x")});export const send=(key:string)=>fetch("/a",{headers:{authorization:`Bearer ${key}`}})',
	}),
	c('feed address built from a link', {
		[A + 'infrastructure/mail/a.ts']:
			'export const mail=(link:string)=>({text:`${link}/rss`})',
	}),
	c('feed address built from an origin', {
		[A + 'infrastructure/mail/a.ts']:
			'export const mail=(url:URL,id:string)=>({text:`${url.origin}/ap/users/${id}.rss`})',
	}),
	c('an enum prop', {
		[f]: '<script>import C from "#lib/C.svelte"</script><C kind="posts"/>',
		[W + 'C.svelte']:
			'<script lang="ts">let {kind}: {kind: "posts" | "video"} = $props()</script><p class={kind}>{kind === "posts" ? m.posts : m.video}</p>',
	}),
	c(
		'option values beside catalog labels',
		'<script>import {messages as m} from "#lib/i18n/en.ts"; const options=[{value:"newest",label:m.newest}]</script>{#each options as o}<option value={o.value}>{o.label}</option>{/each}',
	),
	c(
		'class lists and inline styles',
		'<script>const box="flex items-center gap-2 rounded-xl px-3"; const s=`opacity: ${t}; transform: scale(${t});`</script><p class={box} style={s}>{m.a}</p>',
	),
	c(
		'keyboard event names',
		'<svelte:window onkeydown={(e)=>{if(["Shift","Escape"].includes(e.key)) close()}}/>',
	),
	c('a heading level prop', '<Empty heading="h2" title={m.none}/>'),
	c('style assignment', {
		[W + 'a.ts']: 'Object.assign(node.style,{position:"absolute"})',
	}),
	c('media queries and selectors', {
		[W + 'a.ts']:
			'matchMedia("(hover: hover) and (pointer: fine)"); root.querySelector("a[href], button, input")',
	}),
	c('developer errors', {
		[W + 'a.ts']: 'throw new Error("Store used outside the reader")',
	}),
	c('text of a Source', '<p>{post.title}</p>{@html clean(post.content)}'),
	c('API error codes', {
		[A + 'api/x.ts']:
			'export const a=(r)=>r.code(404).send({error:"not-found"})',
	}),
	c('API exceptions and logs', {
		[A + 'domain/x.ts']:
			'class Refused extends Error{constructor(){super("This Topic has no name")}} throw new Refused(); log.warn({id},"could not load the page")',
	}),
	c('SQL', {
		[A + 'infrastructure/x.ts']:
			'const a=sql`select coalesce(max(position), 0) from topics`; client.query("select pg_advisory_lock($1)")',
	}),
	c('a header', {
		[A + 'api/x.ts']:
			'res.writeHead(200,{"cache-control":"no-store, no-transform"})',
	}),
	c('email markup around values', {
		[A + 'infrastructure/mail/x.ts']:
			'markup`<a href="${url}" style="color:red">${post.title}</a>&middot;`',
	}),
]
for (const [name, files] of accepted)
	test(`accepts ${name}`, () => assert.deepEqual(check(files), []))

test('tells sentences and labels from code', () => {
	for (const text of [
		'Save',
		'Save changes',
		'could not load',
		'Loading…',
		'Couldn’t save.',
		'сохранить',
		'Sign-in failed',
		'<b>Save</b>',
	])
		assert.equal(readsLikeCopy(text), true, text)
	for (const text of [
		'posts',
		'topics.organize',
		'flex items-center px-2',
		'/settings?tab=general',
		'https://a.test/A',
		'translate(1px, 2px)',
		'application/json',
		'<br>',
		'--',
		'Escape',
	])
		assert.equal(readsLikeCopy(text), false, text)
})

test('an exemption by name covers that constant only and must stay in use', () => {
	const file = A + 'infrastructure/x.ts'
	const policy = (within) => ({
		exceptions: [
			{
				file,
				rule: 'unlisted-text',
				within,
				reason: 'Messages of a driver, matched to detect an outage.',
			},
		],
	})
	const sources = new Map([
		[file, 'const DRIVER=["Connection lost"]; const other=["Not exempt"]'],
	])
	assert.deepEqual(
		checkSources(sources, policy('DRIVER')).map((item) => item.value),
		['Not exempt'],
	)
	assert.throws(() => checkSources(sources, policy('GONE')), /Unused/)
})

test('explains how a text reaches the reader', () => {
	const [finding] = checkSources(
		new Map([[f, '<script>const a = "zq"; const b = a</script><p>{b}</p>']]),
		undefined,
		{ explain: true },
	)
	assert.equal(finding.why.at(-1), `${f}:1 "zq"`)
})
