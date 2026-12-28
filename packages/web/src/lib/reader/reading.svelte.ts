import {
	DEFAULT_FONT,
	DEFAULT_SIZE,
	readingFontOf,
	readingSizeOf,
	type ReadingFont,
	type ReadingSize,
} from './reading-rule.ts'

const read = (key: string) => {
	try {
		return localStorage.getItem(key)
	} catch {
		/* Storage is optional. */
		return null
	}
}

const save = (key: string, value: string, standard: string) => {
	try {
		if (value === standard) localStorage.removeItem(key)
		else localStorage.setItem(key, value)
	} catch {
		/* Storage is optional. */
	}
}

/** The reading settings of this device, like the theme (`theme.svelte.ts`). */
class ReadingController {
	font = $state<ReadingFont>(DEFAULT_FONT)
	size = $state<ReadingSize>(DEFAULT_SIZE)

	constructor() {
		if (typeof window === 'undefined') return
		this.font = readingFontOf(read('reading-font'))
		this.size = readingSizeOf(read('reading-size'))
		this.apply()
	}

	chooseFont(next: string) {
		this.font = readingFontOf(next)
		save('reading-font', this.font, DEFAULT_FONT)
		this.apply()
	}

	chooseSize(next: string) {
		this.size = readingSizeOf(next)
		save('reading-size', this.size, DEFAULT_SIZE)
		this.apply()
	}

	private apply() {
		const { dataset } = document.documentElement
		dataset.readingFont = this.font
		dataset.readingSize = this.size
	}
}

export const reading = new ReadingController()
