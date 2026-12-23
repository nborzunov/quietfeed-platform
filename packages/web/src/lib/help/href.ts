/** The docs, reachable from Help in the account menu and signed out. */
export const HELP_HREF = '/help'

export function guideHref(slug: string): string {
	return `${HELP_HREF}/${slug}`
}

export const GETTING_STARTED_HREF = guideHref('getting-started')
