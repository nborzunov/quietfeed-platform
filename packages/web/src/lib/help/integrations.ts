import { messages as m } from '../i18n/en.ts'

const { pages, headings } = m.help.integrations

export type IntegrationSlug = keyof typeof pages

/** One platform's page: the same questions for each, so they compare easily. */
export type Integration = {
	slug: IntegrationSlug
	title: string
	summary: string
	sections: readonly { heading: string; points: readonly string[] }[]
}

function integration(slug: IntegrationSlug): Integration {
	const text = pages[slug]
	return {
		slug,
		title: text.title,
		summary: text.summary,
		sections: (Object.keys(headings) as (keyof typeof headings)[]).map(
			(section) => ({ heading: headings[section], points: text[section] }),
		),
	}
}

/** In the order the catalog lists them. */
export const integrations: readonly Integration[] = (
	Object.keys(pages) as IntegrationSlug[]
).map(integration)

export function findIntegration(slug: string): Integration | null {
	return integrations.find((entry) => entry.slug === slug) ?? null
}
