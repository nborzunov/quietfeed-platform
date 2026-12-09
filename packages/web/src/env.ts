import { defineEnvVars } from '@sveltejs/kit/env'

export const variables = defineEnvVars({
	DATABASE_URL: { description: 'The database connection string.' },
	PUBLIC_SENTRY_DSN: {
		public: true,
		static: true,
		schema: (value) => value ?? '',
	},
	PUBLIC_SENTRY_ENVIRONMENT: {
		public: true,
		static: true,
		schema: (value) => value || 'development',
	},
	PUBLIC_SENTRY_RELEASE: {
		public: true,
		static: true,
		schema: (value) => value || 'unknown',
	},
})
