import { readSetting, saveSetting } from './device-setting.ts'
import { DEFAULT_SPEED, speedOf, type Speed } from './speed-rule.ts'

/** How fast episodes play on this device, like the reading settings (`reading.svelte.ts`). */
class SpeedController {
	value = $state<Speed>(DEFAULT_SPEED)

	constructor() {
		if (typeof window !== 'undefined')
			this.value = speedOf(readSetting('playback-speed'))
	}

	choose(next: string) {
		this.value = speedOf(next)
		saveSetting('playback-speed', String(this.value), String(DEFAULT_SPEED))
	}
}

export const speed = new SpeedController()
