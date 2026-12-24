/*
 * The visible opt-out from the mock guard in `test.ts`. It lives apart, without
 * imports, so `fixtures.ts` stays loadable by plain Node (scripts/ui-fixtures.test.mjs).
 */

const excused = new WeakSet<object>()

/**
 * Marks a `route.fulfill` answer the API would never give, and says why the test
 * needs it: a proxy's page, a malformed body. Everything else must follow its contract.
 */
export function offContract<T extends object>(_why: string, answer: T): T {
	excused.add(answer)
	return answer
}

/** A failure carrying server text on purpose, to prove the reader never sees it. */
export function rawServerText<
	T extends { status: number; json: { error: string; message: string } },
>(answer: T): T {
	return offContract('the web app must never show server text', answer)
}

export function isOffContract(answer: object): boolean {
	return excused.has(answer)
}
