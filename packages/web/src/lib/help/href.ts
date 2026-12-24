/** The docs, reachable from Help in the account menu and signed out. */
export const HELP_HREF = '/help'

export function guideHref(slug: string): string {
	return `${HELP_HREF}/${slug}`
}

export const GETTING_STARTED_HREF = guideHref('getting-started')

/** The list of platforms the app can follow, and what each one allows. */
export const INTEGRATIONS_HREF = guideHref('integrations')

export function integrationHref(slug: string): string {
	return `${INTEGRATIONS_HREF}/${slug}`
}
