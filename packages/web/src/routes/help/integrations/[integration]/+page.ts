import { error } from '@sveltejs/kit'
import { findIntegration } from '#lib/help/integrations.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = ({ params }) => {
	const integration = findIntegration(params.integration)
	if (!integration) error(404, 'not-found')
	return { integration }
}
