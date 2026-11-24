/**
 * Query flag on `/sign-in` after the session ended mid-use (a request answered
 * 401 `signed-out`), so Sign in can say why the reader is there.
 */
export const SESSION_ENDED_PARAM = 'session=ended'

export function sessionEnded(url: {
	searchParams: { get(name: string): string | null }
}): boolean {
	return url.searchParams.get('session') === 'ended'
}
