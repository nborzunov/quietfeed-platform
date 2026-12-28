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
