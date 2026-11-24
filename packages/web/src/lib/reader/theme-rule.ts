/**
 * The theme for a saved preference: `light` or `dark` wins, anything else
 * follows the system. `app.html`'s inline pre-paint script applies the same
 * rule before the app loads (it must stay inline, so it can't import this);
 * `theme-rule.test.ts` runs that script and checks both agree.
 */
export function themeOf(
	stored: string | null,
	systemDark: boolean,
): { dark: boolean; colorScheme: string } {
	if (stored === 'light' || stored === 'dark')
		return { dark: stored === 'dark', colorScheme: stored }
	return { dark: systemDark, colorScheme: 'light dark' }
}
