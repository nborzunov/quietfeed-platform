import type { PushDeviceView } from '../api.ts'
import { messages as m } from '../i18n/en.ts'

/** "Firefox on Android", or as much of it as the browser told. */
export function deviceName({
	browser,
	os,
}: Pick<PushDeviceView, 'browser' | 'os'>): string {
	if (browser && os) return m.push.on(browser, os)
	if (browser) return browser
	return os ? m.push.browserOn(os) : m.push.unknownBrowser
}
