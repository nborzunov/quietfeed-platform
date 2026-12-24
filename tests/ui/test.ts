import {
	expect,
	test as base,
	type BrowserContext,
	type Page,
	type Route,
} from '@playwright/test'
import { failure } from '../../packages/api/src/api/contracts/common.ts'
import {
	routeContracts,
	type RouteContract,
} from '../../packages/api/src/api/contracts/registry.ts'
import { isOffContract } from './off-contract.ts'

/*
 * The `test` every browser spec uses. The specs run against a hand-written mock
 * API; this module keeps the mocks honest: every `/api` answer given through
 * `route.fulfill`, by `readerFixture` or by a spec's own `page.route`, is
 * compared with the API's shared contracts, and a test whose mocks break one
 * fails. `offContract` and `rawServerText` excuse a single answer, on purpose
 * and in sight.
 */

export { expect }
export type { Locator, Page } from '@playwright/test'
export { offContract, rawServerText } from './off-contract.ts'

type Answer = NonNullable<Parameters<Route['fulfill']>[0]>

export const test = base.extend({
	context: async ({ context }, use) => {
		const problems: string[] = []
		watchMocks(context, problems)
		const newPage = context.newPage.bind(context)
		context.newPage = async () => {
			const page = await newPage()
			watchMocks(page, problems)
			return page
		}
		await use(context)
		expect(
			[...new Set(problems)],
			'mocked /api answers must follow the API contracts (packages/api/src/api/contracts)',
		).toEqual([])
	},
})

type RouteHandler = Parameters<Page['route']>[1]

/** Checks the API answers of every route added to `target` from now on. */
function watchMocks(target: Page | BrowserContext, problems: string[]) {
	const watched = new WeakMap<RouteHandler, RouteHandler>()
	const route = target.route.bind(target)
	const unroute = target.unroute.bind(target)
	target.route = (url, handler, options) => {
		const checked: RouteHandler = (route, request) => {
			watchAnswer(route, problems)
			return handler(route, request)
		}
		watched.set(handler, checked)
		return route(url, checked, options)
	}
	target.unroute = (url, handler) =>
		unroute(url, handler && (watched.get(handler) ?? handler))
}

/** Routes already checked: handlers that fall back pass the same one on. */
const watchedRoutes = new WeakSet<Route>()

function watchAnswer(route: Route, problems: string[]) {
	const url = new URL(route.request().url())
	if (watchedRoutes.has(route) || !isApiUrl(url)) return
	watchedRoutes.add(route)
	const fulfill = route.fulfill.bind(route)
	route.fulfill = (answer = {}) => {
		const method = route.request().method()
		const path = url.pathname.slice('/api'.length)
		const found = mockProblems(method, path, answer)
		const name = `${method} ${path} → ${answer.status ?? 200}`
		if (!isOffContract(answer))
			problems.push(...found.map((problem) => `${name}: ${problem}`))
		else if (!found.length)
			problems.push(`${name}: follows its contract, so it needs no opt-out`)
		return fulfill(answer)
	}
}

/** The app under test answers `/api` on its own local origin. */
function isApiUrl(url: URL): boolean {
	return (
		/^(127\.0\.0\.1|localhost)$/.test(url.hostname) &&
		url.pathname.startsWith('/api/')
	)
}

/** Why the API could not have given this answer; empty when it could. */
export function mockProblems(
	method: string,
	path: string,
	answer: Answer,
): string[] {
	const contract = contractOf(method, path)
	if (!contract) return ['no contract describes this route']
	const status = answer.status ?? 200
	// Any route can fail with the shared body; a contract lists its special ones.
	const schema =
		contract.schema.response[status] ?? (status >= 400 ? failure : undefined)
	if (!schema) return [`the contract has no ${status} answer`]

	const text =
		answer.json === undefined
			? String(answer.body ?? '')
			: JSON.stringify(answer.json)
	// The contract of a file download is its text.
	if (schema.safeParse(text).success) return []
	let body: unknown
	try {
		body = JSON.parse(text)
	} catch {
		return ['the body is not JSON']
	}
	const parsed = schema.safeParse(body)
	if (!parsed.success)
		return parsed.error.issues.map(
			(issue) => `${issue.path.join('.')}: ${issue.message}`,
		)
	return unknownFields(body, parsed.data).map(
		(field) => `${field}: not in the contract`,
	)
}

function contractOf(method: string, path: string): RouteContract | undefined {
	const segments = path.split('/')
	const fits = ({ url }: RouteContract, exact: boolean) => {
		const parts = url.split('/')
		return (
			parts.length === segments.length &&
			parts.every(
				(part, index) =>
					part === segments[index] || (!exact && part.startsWith(':')),
			)
		)
	}
	const candidates = routeContracts.filter(
		(contract) => contract.method === method,
	)
	// As the API's router does, a literal path wins over a parameter.
	return (
		candidates.find((contract) => fits(contract, true)) ??
		candidates.find((contract) => fits(contract, false))
	)
}

/** Paths in `sent` that parsing dropped: the API would never send them. */
function unknownFields(sent: unknown, parsed: unknown, at = ''): string[] {
	if (typeof sent !== 'object' || sent === null) return []
	const known = parsed as Record<string, unknown>
	return Object.entries(sent).flatMap(([key, value]) => {
		const path = at ? `${at}.${key}` : key
		return Object.hasOwn(known, key)
			? unknownFields(value, known[key], path)
			: [path]
	})
}
