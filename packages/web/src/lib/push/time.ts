/** What `work` gives, or `otherwise` when it takes longer than `ms`. */
export function atMost<T, U>(
	ms: number,
	work: Promise<T>,
	otherwise: () => U | Promise<U>,
): Promise<T | U> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const late = new Promise<U>((resolve, reject) => {
		timer = setTimeout(() => {
			Promise.resolve().then(otherwise).then(resolve, reject)
		}, ms)
	})
	return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/** `fetch` that is stopped after `ms`, for requests other push work waits for. */
export const fetchWithin =
	(ms: number): typeof fetch =>
	(input, init) =>
		fetch(input, { ...init, signal: AbortSignal.timeout(ms) })

/** Push work holds the lock during its few requests, so each is limited. */
export const REQUEST_MS = 10_000
