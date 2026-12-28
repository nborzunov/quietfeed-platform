import { readSetting, saveSetting } from './device-setting.ts'
import {
	DEFAULT_FONT,
	DEFAULT_SIZE,
	readingFontOf,
	readingSizeOf,
	type ReadingFont,
	type ReadingSize,
} from './reading-rule.ts'

/** The reading settings of this device, like the theme (`theme.svelte.ts`). */
class ReadingController {
	font = $state<ReadingFont>(DEFAULT_FONT)
	size = $state<ReadingSize>(DEFAULT_SIZE)

	constructor() {
		if (typeof window === 'undefined') return
		this.font = readingFontOf(readSetting('reading-font'))
		this.size = readingSizeOf(readSetting('reading-size'))
		this.apply()
	}

	chooseFont(next: string) {
		this.font = readingFontOf(next)
		saveSetting('reading-font', this.font, DEFAULT_FONT)
		this.apply()
	}

	chooseSize(next: string) {
		this.size = readingSizeOf(next)
		saveSetting('reading-size', this.size, DEFAULT_SIZE)
		this.apply()
	}

	private apply() {
		const { dataset } = document.documentElement
		dataset.readingFont = this.font
		dataset.readingSize = this.size
	}
}

export const reading = new ReadingController()
