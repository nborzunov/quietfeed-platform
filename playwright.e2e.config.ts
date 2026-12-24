import { defineConfig } from '@playwright/test'

/**
 * End-to-end suite against the real stack (`tests/e2e/support/stack.ts`): two API
 * instances behind a proxy, Redis in Docker and a disposable PostgreSQL database
 * next to TEST_DATABASE_URL. It skips when Docker or the database is unavailable,
 * except in CI, where that fails. CI runs all of it. The whole suite takes minutes,
 * so `pnpm verify` runs only the cases tagged `@smoke` (`pnpm test:smoke`).
 */
export default defineConfig({
	testDir: './tests/e2e',
	outputDir: './test-results/e2e',
	fullyParallel: false,
	workers: 1,
	timeout: 180_000,
	expect: { timeout: 20_000 },
	forbidOnly: !!process.env.CI,
	retries: 0,
	reporter: [['list']],
	use: {
		browserName: 'chromium',
		locale: 'en-GB',
		timezoneId: 'UTC',
		reducedMotion: 'reduce',
		viewport: { width: 1440, height: 960 },
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
})
