import { failure } from '../../packages/api/src/api/contracts/common.ts'
import {
	routeContracts,
	type RouteContract,
} from '../../packages/api/src/api/contracts/registry.ts'

/*
 * Checks a mocked answer against the API's shared contracts. Browser specs use
 * it through `tests/ui/test.ts`, the reader session's tests through their fake
 * `fetch`; plain Node needs `node-imports.ts` loaded first.
 */

/** Why the API could not have given this answer; empty when it could. */
export function answerProblems(
	method: string,
	path: string,
	{ status, text }: { status: number; text: string },
): string[] {
	const contract = contractOf(method, path)
	if (!contract) return ['no contract describes this route']
	// Any route can fail with the shared body; a contract lists its special ones.
	const schema =
		contract.schema.response[status] ?? (status >= 400 ? failure : undefined)
	if (!schema) return [`the contract has no ${status} answer`]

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
export function unknownFields(
	sent: unknown,
	parsed: unknown,
	at = '',
): string[] {
	if (typeof sent !== 'object' || sent === null) return []
	const known = parsed as Record<string, unknown>
	return Object.entries(sent).flatMap(([key, value]) => {
		const path = at ? `${at}.${key}` : key
		return Object.hasOwn(known, key)
			? unknownFields(value, known[key], path)
			: [path]
	})
}
