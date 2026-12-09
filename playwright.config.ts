import { defineConfig } from '@playwright/test'
import { fixtureOrigin } from './tests/ui/fixtures.ts'

const port = new URL(fixtureOrigin).port || '80'

export default defineConfig({
	testDir: './tests/ui',
	outputDir: './test-results/interaction',
	fullyParallel: true,
	workers: 2,
	timeout: 60_000,
	expect: { timeout: 15_000 },
	forbidOnly: !!process.env.CI,
	retries: 0,
	reporter: [
		['list'],
		[
			'html',
			{
				open: 'never',
				outputFolder: process.env.UI_REVIEW_RUN_DIR
					? `${process.env.UI_REVIEW_RUN_DIR}/report`
					: 'playwright-report',
			},
		],
	],
	use: {
		baseURL: fixtureOrigin,
		browserName: 'chromium',
		locale: 'en-GB',
		timezoneId: 'UTC',
		reducedMotion: 'reduce',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	// Exercise desktop and mobile interactions once each. Run visual cases in both themes.
	projects: [
		{
			name: 'desktop-light',
			use: { viewport: { width: 1440, height: 960 }, colorScheme: 'light' },
		},
		{
			name: 'desktop-dark',
			grep: /@visual/,
			use: { viewport: { width: 1440, height: 960 }, colorScheme: 'dark' },
		},
		{
			name: 'mobile-light',
			grep: /@visual/,
			use: {
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
				colorScheme: 'light',
			},
		},
		{
			name: 'mobile-dark',
			use: {
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
				colorScheme: 'dark',
			},
		},
	],
	webServer:
		process.env.UI_SERVER === 'caddy'
			? undefined
			: {
					// `pnpm verify` builds first and sets UI_SERVER=preview: serving the build is
					// several times faster than the dev server, which compiles modules on demand.
					command: `pnpm --filter web exec vite ${
						process.env.UI_SERVER === 'preview' ? 'preview ' : ''
					}--host 127.0.0.1 --port ${port} --strictPort`,
					url: fixtureOrigin,
					reuseExistingServer: false,
					env: {
						DATABASE_URL: 'postgres://fixture:fixture@127.0.0.1:1/unused',
					},
				},
})
