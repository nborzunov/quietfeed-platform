const storageKey = 'theme'
export type ThemePreference = 'system' | 'light' | 'dark'

class ThemeController {
	preference = $state<ThemePreference>('system')
	dark = $state(false)
	private media: MediaQueryList | undefined

	constructor() {
		if (typeof window === 'undefined') return
		this.media = window.matchMedia('(prefers-color-scheme: dark)')
		try {
			const saved = localStorage.getItem(storageKey)
			if (saved === 'light' || saved === 'dark') this.preference = saved
		} catch {
			/* Storage is optional. */
		}
		this.apply()
		this.media.addEventListener('change', () => {
			if (this.preference === 'system') this.apply()
		})
	}

	choose(next: string) {
		if (next !== 'system' && next !== 'light' && next !== 'dark') return
		this.preference = next
		try {
			if (next === 'system') localStorage.removeItem(storageKey)
			else localStorage.setItem(storageKey, next)
		} catch {
			/* Storage is optional. */
		}
		this.apply()
	}

	private apply() {
		this.dark =
			this.preference === 'dark' ||
			(this.preference === 'system' && !!this.media?.matches)
		document
			.querySelector('meta[name="color-scheme"]')
			?.setAttribute(
				'content',
				this.preference === 'system' ? 'light dark' : this.preference,
			)
		document.documentElement.classList.toggle('dark', this.dark)
	}
}

export const theme = new ThemeController()
