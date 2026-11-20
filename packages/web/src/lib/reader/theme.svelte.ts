const storageKey = 'theme'

class ThemeController {
	dark = $state(false)

	constructor() {
		if (typeof window === 'undefined') return
		this.dark = document.documentElement.classList.contains('dark')
		const media = window.matchMedia('(prefers-color-scheme: dark)')
		media.addEventListener('change', (event) => {
			if (localStorage.getItem(storageKey)) return
			this.set(event.matches)
		})
	}

	toggle() {
		this.choose(!this.dark)
	}

	choose(next: boolean) {
		localStorage.setItem(storageKey, next ? 'dark' : 'light')
		this.set(next)
	}

	set(dark: boolean) {
		this.dark = dark
		document.documentElement.classList.toggle('dark', dark)
	}
}

export const theme = new ThemeController()
