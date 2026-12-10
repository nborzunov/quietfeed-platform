import type { HandleClientError } from '@sveltejs/kit/hooks'
import {
	PUBLIC_SENTRY_DSN,
	PUBLIC_SENTRY_ENVIRONMENT,
	PUBLIC_SENTRY_RELEASE,
} from '$app/env/public'
import { scrubEvent } from '../../api/src/infrastructure/observability/scrubEvent'

let sentry: typeof import('@sentry/browser') | undefined

export async function init() {
	if (!PUBLIC_SENTRY_DSN.trim()) return
	try {
		const sdk = await import('@sentry/browser')
		sdk.init({
			dsn: PUBLIC_SENTRY_DSN,
			environment: PUBLIC_SENTRY_ENVIRONMENT,
			release: PUBLIC_SENTRY_RELEASE,
			defaultIntegrations: false,
			integrations: [sdk.globalHandlersIntegration()],
			sendClientReports: false,
			transportOptions: {
				fetchOptions: { credentials: 'omit', referrerPolicy: 'no-referrer' },
			},
			beforeSend: (event) => scrubEvent(event),
		})
		sentry = sdk
	} catch {
		// The static app can load even when the SDK fails to load.
	}
}

export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind !== 'unknown') return
	try {
		sentry?.captureException(error)
	} catch {
		// Preserve SvelteKit's normal error response.
	}
}
