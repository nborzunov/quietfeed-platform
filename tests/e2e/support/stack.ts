import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/*
 * The real stack for end-to-end runs: a disposable PostgreSQL database, Redis in
 * Docker, two API processes behind a round-robin proxy, the Vite dev server in
 * front, a local fixture RSS server and a file mail sink. Every process and
 * container it starts is stopped by `close()`; nothing else is touched.
 */

const root = path.resolve(__dirname, '../../..')
const apiRoot = path.join(root, 'packages/api')
const webRoot = path.join(root, 'packages/web')
const requireApi = createRequire(path.join(apiRoot, 'package.json'))
/** The part of `pg` (an API dependency) the suite uses. */
type PgPool = {
	query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>
	end(): Promise<void>
}
const { Pool } = requireApi('pg') as {
	Pool: new (options: { connectionString?: string; max?: number }) => PgPool
}

export const databaseUrl =
	process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL

function docker(args: string[], timeout = 60_000) {
	return spawnSync('docker', args, { encoding: 'utf8', timeout })
}

export function dockerAvailable(): boolean {
	return docker(['info', '--format', '{{.ServerVersion}}'], 15_000).status === 0
}

/** Why the suite cannot run here, or undefined. */
export async function unavailableReason(): Promise<string | undefined> {
	if (!databaseUrl) return 'Set TEST_DATABASE_URL (or E2E_DATABASE_URL)'
	if (!dockerAvailable()) return 'Docker is not available'
	const pool = new Pool({ connectionString: databaseUrl, max: 1 })
	try {
		await pool.query('select 1')
	} catch (error) {
		return `PostgreSQL is not reachable: ${(error as Error).message}`
	} finally {
		await pool.end()
	}
	return undefined
}

export async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer()
		server.once('error', reject)
		server.listen(0, '127.0.0.1', () => {
			const address = server.address()
			server.close(() =>
				address && typeof address === 'object'
					? resolve(address.port)
					: reject(new Error('No free port')),
			)
		})
	})
}

export async function eventually<T>(
	check: () => T | Promise<T>,
	timeoutMs = 30_000,
	intervalMs = 250,
): Promise<T> {
	const deadline = Date.now() + timeoutMs
	for (;;) {
		try {
			return await check()
		} catch (error) {
			if (Date.now() > deadline) throw error
			await sleep(intervalMs)
		}
	}
}

// ---------------------------------------------------------------- fixture feeds

type FixturePost = { id: string; title: string; at: Date }

/** Serves `/feeds/<name>.xml`; Posts are added during a test. */
class FeedServer {
	readonly feeds = new Map<string, FixturePost[]>()
	delayMs = 0
	#server?: http.Server
	port = 0

	async start() {
		this.port = await freePort()
		this.#server = http.createServer(async (request, response) => {
			const match = request.url?.match(/^\/feeds\/([\w-]+)\.xml/)
			const posts = match ? this.feeds.get(match[1]!) : undefined
			if (!posts) {
				response.writeHead(404).end()
				return
			}
			if (this.delayMs) await sleep(this.delayMs)
			response.writeHead(200, { 'content-type': 'application/rss+xml' })
			response.end(rss(match![1]!, posts, this.origin))
		})
		await new Promise<void>((resolve) =>
			this.#server!.listen(this.port, '127.0.0.1', resolve),
		)
	}

	get origin() {
		return `http://127.0.0.1:${this.port}`
	}

	/** A new feed with `initial` Posts; returns its URL. */
	create(name: string, initial = 2): string {
		this.feeds.set(name, [])
		this.add(name, initial)
		return `${this.origin}/feeds/${name}.xml`
	}

	/** Adds Posts to the top of a feed; returns their titles. */
	add(name: string, count: number): string[] {
		const posts = this.feeds.get(name)!
		// The feed's dates carry whole seconds. Round up, so a Post added right
		// after subscribing is not dated before the Subscription: the older-Posts
		// load would store it as an older Post, read and without a Notification.
		const at = new Date(Math.ceil(Date.now() / 1000) * 1000)
		const titles: string[] = []
		for (let index = 0; index < count; index++) {
			const n = posts.length + 1
			const title = `${name} story ${n}`
			posts.unshift({ id: `${name}-${n}`, title, at })
			titles.push(title)
		}
		return titles
	}

	close() {
		this.#server?.closeAllConnections()
		this.#server?.close()
	}
}

const escape = (value: string) =>
	value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function rss(name: string, posts: FixturePost[], origin: string) {
	const items = posts
		.map(
			(post) => `<item>
	<guid>${origin}/posts/${post.id}</guid>
	<title>${escape(post.title)}</title>
	<link>${origin}/posts/${post.id}</link>
	<pubDate>${post.at.toUTCString()}</pubDate>
	<description>${escape(`About ${post.title}.`)}</description>
</item>`,
		)
		.join('\n')
	return `<?xml version="1.0"?>
<rss version="2.0"><channel>
<title>${escape(`Fixture ${name}`)}</title>
<link>${origin}/</link>
<description>Local fixture feed</description>
${items}
</channel></rss>`
}

// ---------------------------------------------------------------- Redis

class Redis {
	readonly name = `dn-e2e-redis-${randomUUID().slice(0, 8)}`
	port = 0

	async start() {
		this.port = await freePort()
		// On Linux a published port gives the container its own network interface,
		// whose IPv6 address arrives about two seconds later. Chromium then drops
		// every request in flight (ERR_NETWORK_CHANGED), which could leave the
		// first page blank. The host's network adds no interface. Elsewhere Docker
		// runs in a virtual machine, so publishing a port is safe.
		const onHost = process.platform === 'linux'
		const run = docker(
			[
				'run',
				'-d',
				'--name',
				this.name,
				...(onHost
					? ['--network', 'host']
					: ['-p', `127.0.0.1:${this.port}:${this.port}`]),
				'redis:7',
				'redis-server',
				'--port',
				String(this.port),
				...(onHost ? ['--bind', '127.0.0.1'] : []),
				'--appendonly',
				'yes',
			],
			180_000,
		)
		if (run.status !== 0)
			throw new Error(`Could not start Redis: ${run.stderr}`)
		await this.ready()
	}

	get url() {
		return `redis://127.0.0.1:${this.port}`
	}

	async ready() {
		await eventually(
			() => {
				const ping = docker(
					['exec', this.name, 'redis-cli', '-p', String(this.port), 'ping'],
					10_000,
				)
				if (ping.stdout.trim() !== 'PONG') throw new Error('Redis not ready')
			},
			30_000,
			100,
		)
	}

	stop() {
		docker(['stop', '--time', '2', this.name])
	}

	async resume() {
		docker(['start', this.name])
		await this.ready()
	}

	remove() {
		docker(['rm', '-f', '-v', this.name])
	}
}

// ---------------------------------------------------------------- API instances

class Api {
	#process?: ChildProcess
	readonly log: string[] = []
	port = 0

	constructor(
		readonly name: string,
		private readonly env: () => NodeJS.ProcessEnv,
	) {}

	async start() {
		this.port ||= await freePort()
		const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
			cwd: apiRoot,
			env: { ...this.env(), PORT: String(this.port) },
			stdio: ['ignore', 'pipe', 'pipe'],
		})
		this.#process = child
		const collect = (chunk: Buffer) => this.log.push(chunk.toString())
		child.stdout!.on('data', collect)
		child.stderr!.on('data', collect)
		await eventually(
			async () => {
				if (child.exitCode !== null)
					throw new Error(
						`${this.name} exited:\n${this.log.join('').slice(-3000)}`,
					)
				const response = await fetch(`${this.url}/health`)
				if (!response.ok) throw new Error('not ready')
			},
			120_000,
			300,
		)
	}

	get url() {
		return `http://127.0.0.1:${this.port}`
	}

	get running() {
		return (
			!!this.#process &&
			this.#process.exitCode === null &&
			!this.#process.killed
		)
	}

	kill() {
		this.#process?.kill('SIGKILL')
	}

	async stop() {
		const child = this.#process
		if (!child || child.exitCode !== null) return
		const exited = new Promise((resolve) => child.once('exit', resolve))
		child.kill('SIGTERM')
		await Promise.race([exited, sleep(10_000)])
		child.kill('SIGKILL')
	}
}

/** Round-robin HTTP proxy; an upstream that refuses connections is skipped. */
class Proxy {
	#server?: http.Server
	#next = 0
	port = 0

	constructor(private readonly upstreams: Api[]) {}

	async start() {
		this.port = await freePort()
		this.#server = http.createServer((request, response) => {
			const order = this.upstreams.map(
				(_, index) =>
					this.upstreams[(this.#next + index) % this.upstreams.length]!,
			)
			this.#next += 1
			const body: Buffer[] = []
			request.on('data', (chunk: Buffer) => body.push(chunk))
			request.on('end', () =>
				this.#forward(order, request, Buffer.concat(body), response),
			)
		})
		await new Promise<void>((resolve) =>
			this.#server!.listen(this.port, '127.0.0.1', resolve),
		)
	}

	#forward(
		order: Api[],
		request: http.IncomingMessage,
		body: Buffer,
		response: http.ServerResponse,
	) {
		const [upstream, ...rest] = order
		if (!upstream) {
			response.writeHead(502).end()
			return
		}
		const outgoing = http.request(
			{
				host: '127.0.0.1',
				port: upstream.port,
				method: request.method,
				path: request.url,
				headers: { ...request.headers, host: `127.0.0.1:${upstream.port}` },
			},
			(reply) => {
				response.writeHead(reply.statusCode ?? 502, reply.headers)
				response.flushHeaders()
				reply.pipe(response)
			},
		)
		outgoing.on('error', () => {
			if (!response.headersSent) this.#forward(rest, request, body, response)
			else response.destroy()
		})
		response.on('close', () => outgoing.destroy())
		outgoing.end(body)
	}

	get url() {
		return `http://127.0.0.1:${this.port}`
	}

	close() {
		this.#server?.closeAllConnections()
		this.#server?.close()
	}
}

// ---------------------------------------------------------------- mail sink

export type SentEmail = {
	kind: 'email' | 'sign-in-code' | 'account-deleted'
	to: string
	subject?: string
	text?: string
	html?: string
	headers?: Record<string, string>
	code?: string
}

// ---------------------------------------------------------------- the stack

export class Stack {
	readonly feeds = new FeedServer()
	readonly redis = new Redis()
	readonly mailDir = mkdtempSync(path.join(tmpdir(), 'dn-e2e-mail-'))
	readonly apis: Api[]
	readonly proxy: Proxy
	#web?: ChildProcess
	readonly webLog: string[] = []
	webPort = 0
	database = ''
	#pool?: PgPool

	constructor() {
		const env = () => ({
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			NODE_ENV: 'development' as const,
			DATABASE_URL: this.database,
			REDIS_URL: this.redis.url,
			HOST: '127.0.0.1',
			LOG_LEVEL: 'info',
			CRAWL_EVERY_MS: '1000',
			SESSION_SECRET: 'end-to-end-suite-secret-at-least-32-characters',
			WEB_ORIGIN: this.webOrigin,
			DEV_TRUSTED_FEED_HOSTS: `127.0.0.1:${this.feeds.port}`,
			MAIL_SINK_DIR: this.mailDir,
			DELIVERY_RECONCILE_EVERY_MS: '2000',
			DELIVERY_STUCK_AFTER_MS: '3000',
		})
		this.apis = [new Api('api-1', env), new Api('api-2', env)]
		this.proxy = new Proxy(this.apis)
	}

	get webOrigin() {
		return `http://localhost:${this.webPort}`
	}

	async start() {
		const name = `dn_e2e_${randomUUID().replaceAll('-', '').slice(0, 10)}`
		const admin = new Pool({ connectionString: databaseUrl, max: 1 })
		await admin.query(`CREATE DATABASE ${name}`)
		await admin.end()
		const url = new URL(databaseUrl!)
		url.pathname = `/${name}`
		this.database = url.toString()
		this.webPort = await freePort()
		await Promise.all([this.feeds.start(), this.redis.start()])
		await Promise.all(this.apis.map((api) => api.start()))
		await this.proxy.start()
		await this.#startWeb()
		this.#pool = new Pool({ connectionString: this.database, max: 2 })
	}

	async #startWeb() {
		const child = spawn(
			process.execPath,
			[
				path.join(webRoot, 'node_modules/vite/bin/vite.js'),
				'dev',
				'--port',
				String(this.webPort),
				'--strictPort',
				'--host',
				'localhost',
			],
			{
				cwd: webRoot,
				env: { ...process.env, API_PROXY_TARGET: this.proxy.url },
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		)
		this.#web = child
		const collect = (chunk: Buffer) => this.webLog.push(chunk.toString())
		child.stdout!.on('data', collect)
		child.stderr!.on('data', collect)
		await eventually(
			async () => {
				if (child.exitCode !== null)
					throw new Error(`vite exited:\n${this.webLog.join('')}`)
				const response = await fetch(this.webOrigin)
				if (!response.ok) throw new Error('vite not ready')
			},
			120_000,
			500,
		)
	}

	async sql<R extends Record<string, unknown> = Record<string, unknown>>(
		text: string,
		values: unknown[] = [],
	): Promise<R[]> {
		return (await this.#pool!.query(text, values)).rows as R[]
	}

	/** Makes the scheduled crawl pick the Source on its next tick (instead of in 15 min). */
	async makeDue(rssLink: string) {
		await this.sql(
			`UPDATE sources SET due_at = now(), refresh_state = jsonb_set(COALESCE(refresh_state, '{}')::jsonb, '{dueAt}', '0')::text WHERE rss_link = $1`,
			[rssLink],
		)
	}

	/** Clears the five-minute manual refresh cooldown, which subscribing starts. */
	async clearCooldown(rssLink: string) {
		await this.sql(
			`UPDATE sources SET refresh_state = (COALESCE(refresh_state, '{}')::jsonb - 'manualAt')::text WHERE rss_link = $1`,
			[rssLink],
		)
	}

	emails(): SentEmail[] {
		return readdirSync(this.mailDir)
			.sort()
			.map((file) =>
				JSON.parse(readFileSync(path.join(this.mailDir, file), 'utf8')),
			)
	}

	emailsTo(address: string, kind: SentEmail['kind'] = 'email') {
		return this.emails().filter(
			(mail) => mail.to === address && mail.kind === kind,
		)
	}

	signInCode(address: string): string | undefined {
		return this.emailsTo(address, 'sign-in-code').at(-1)?.code
	}

	async close() {
		await this.#pool?.end().catch(() => {})
		this.#web?.kill('SIGTERM')
		await Promise.all(this.apis.map((api) => api.stop()))
		this.proxy.close()
		this.feeds.close()
		this.redis.remove()
		if (this.database) {
			const admin = new Pool({ connectionString: databaseUrl, max: 1 })
			const name = new URL(this.database).pathname.slice(1)
			await admin
				.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
				.catch(() => {})
			await admin.end()
		}
		rmSync(this.mailDir, { recursive: true, force: true })
	}
}
